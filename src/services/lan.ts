import * as Network from 'expo-network';
import { Platform } from 'react-native';
import dgram from 'react-native-udp';

import {
  GOVEE_MULTICAST,
  GOVEE_PROBE,
  GOVEE_REPLY_PORT,
  GOVEE_SCAN_PORT,
  MAGIC_HOME_PORT,
  MAGIC_HOME_PROBE,
  parseGoveeReply,
  parseMagicHomeReply,
  tuyaFromBroadcast,
  TUYA_PORTS,
  type DetectedDevice,
} from '../core/identify';
import { askWhoIsThere, decodeBroadcast } from '../core/tuya/local';
import { MAGIC_HOME_TCP_PORT, MH_QUERY, parseMhState } from '../core/protocols/magicHome';
import { heardUdp, tcp } from './net';
import { fromKasa, fromLifx, fromMdns, fromTwinkly, fromWiz, fromYeelight } from '../core/discover';
import { parseTwinklyReply, TWINKLY_PORT, TWINKLY_PROBE } from '../core/protocols/twinkly';
import { parseWizReply, WIZ_PORT, WIZ_PROBE, WIZ_SYSTEM_CONFIG } from '../core/protocols/wiz';
import { KASA_PORT, KASA_PROBE, kasaEncrypt, parseKasaReply } from '../core/protocols/kasa';
import { MDNS_ADDRESS, MDNS_PORT, MDNS_SERVICES, mdnsDevices, mdnsQuery, parseMdns } from '../core/mdns';
import {
  LIFX_PORT,
  LIFX_TYPE,
  lifxFrame,
  lifxLabel,
  parseLifx,
  parseYeelight,
  YEELIGHT_DISCOVERY_PORT,
  YEELIGHT_MULTICAST,
  YEELIGHT_PROBE,
} from '../core/protocols/udp';
import { Buffer } from 'buffer';
import native from '../../modules/led-strip-native/src';

/** Tuya récents (3.5) : questions et réponses. */
const TUYA_ASK_PORT = 7000;

type UdpSocket = ReturnType<typeof dgram.createSocket>;

/**
 * Permet l'envoi « à tout le monde ». Jamais sur Android, où c'est permis d'office : `setBroadcast` y attend qu'un paquet
 * arrive, et `react-native-udp` n'a que deux tâches. Deux recherches sur un réseau calme, et plus aucun ordre UDP ne
 * partait de toute l'appli (WiZ, LIFX, Govee, et la recherche elle-même ; trouvé le 2026-12-21).
 */
function allowBroadcast(s: UdpSocket): void {
  if (Platform.OS !== 'android') s.setBroadcast(true);
}
interface RemoteInfo {
  address: string;
  port: number;
}

/** Adresse de broadcast du sous-réseau (on suppose un /24, le cas de toutes les box). */
async function subnetBroadcast(): Promise<string | null> {
  const ip = await Network.getIpAddressAsync().catch(() => null);
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip) || ip === '0.0.0.0') return null;
  return ip.replace(/\.\d+$/, '.255');
}


function openRaw(port: number, onMessage: (bytes: Uint8Array, from: RemoteInfo) => void): UdpSocket {
  const socket = dgram.createSocket({ type: 'udp4', reusePort: true });
  socket.on('message', (msg: Buffer, rinfo: RemoteInfo) => onMessage(new Uint8Array(msg), rinfo));
  socket.on('error', () => undefined);
  socket.bind(port);
  return socket;
}

function open(port: number, onMessage: (text: string, from: RemoteInfo) => void, onReady?: (s: UdpSocket) => void): UdpSocket {
  const socket = dgram.createSocket({ type: 'udp4', reusePort: true });
  socket.on('message', (msg: Buffer, rinfo: RemoteInfo) => onMessage(msg.toString('utf8'), rinfo));
  // Un port déjà pris (autre appli) ne doit pas faire échouer le reste du scan.
  socket.on('error', () => undefined);
  socket.bind(port, () => onReady?.(socket));
  return socket;
}

/**
 * Cherche les contrôleurs Wi-Fi du réseau local pendant `durationMs` :
 * Magic Home (sonde UDP 48899), Tuya (écoute 6666/6667), Govee (multicast 4001 → 4002), mDNS (WLED, Hue,
 * Nanoleaf, Elgato, Shelly, ESPHome, Tasmota), Yeelight (multicast 1982), LIFX (broadcast 56700), WiZ (38899),
 * Kasa (9999).
 * Renvoie une fonction d'arrêt anticipé.
 */
/**
 * Verrou multicast d'Android partagé : deux recherches peuvent se chevaucher (celle du démarrage et celle de l'écran
 * d'ajout) ; il n'est rendu qu'à la fin de la dernière, sinon les réponses Govee et mDNS seraient jetées.
 */
let multicastUsers = 0;
const holdMulticast = (): void => {
  if (multicastUsers++ === 0) native?.acquireMulticastLock();
};
const releaseMulticast = (): void => {
  multicastUsers = Math.max(0, multicastUsers - 1);
  if (multicastUsers === 0) native?.releaseMulticastLock();
};

export function scanLan(onDevice: (device: DetectedDevice) => void, durationMs: number): () => void {
  const seen = new Set<string>();
  const report = (d: DetectedDevice | null): void => {
    if (d && !seen.has(d.key)) {
      seen.add(d.key);
      onDevice(d);
    }
  };
  holdMulticast();

  const sockets: UdpSocket[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  /** Arrêtée : plus aucun envoi ni minuteur (des réponses asynchrones peuvent arriver après). */
  let stopped = false;

  // Magic Home : les anciens contrôleurs ne répondent qu'à une sonde partie du port 48899 (flux_led, scanner.py :
  // « Legacy devices require source port to be the discovery port ») ; six envois (« at least 6 for 0xA1 models »).
  const onMagicHome = (text: string, from: RemoteInfo): void => {
    const d = parseMagicHomeReply(text, from.address);
    if (!d) return;
    // Un pont MiLight iBox répond au même message (modèle « HF-LPB100 ») : on vérifie qu'il parle Magic Home.
    if (d.model === 'HF-LPB100') {
      void tcp(d.address, MAGIC_HOME_TCP_PORT, MH_QUERY, 14)
        .then((reply) => {
          if (parseMhState(reply)) report(d);
        })
        .catch(() => undefined);
      return;
    }
    report(d);
  };
  for (const port of [MAGIC_HOME_PORT, 0]) {
    sockets.push(
      open(port, onMagicHome, (s) => {
        allowBroadcast(s);
        void subnetBroadcast().then((subnet) => {
          if (stopped) return;
          const targets = ['255.255.255.255', ...(subnet ? [subnet] : [])];
          for (const delay of [0, 400, 1000, 2000, 3500, 5500]) {
            timers.push(
              setTimeout(() => {
                for (const t of targets) s.send(MAGIC_HOME_PROBE, undefined, undefined, MAGIC_HOME_PORT, t);
              }, delay),
            );
          }
        });
      }),
    );
  }

  const onTuya = (port: number) => (bytes: Uint8Array, from: RemoteInfo): void => {
    const info = decodeBroadcast(bytes);
    // Sur 7000 passent aussi les questions des applis, la nôtre comprise : sans identifiant, ce n'est pas un appareil.
    if (info || (port !== 0 && port !== TUYA_ASK_PORT)) report(tuyaFromBroadcast(from.address, info));
  };
  for (const port of TUYA_PORTS) sockets.push(openRaw(port, onTuya(port)));
  // Certains Tuya récents ne s'annoncent que si on demande.
  const tuya = openRaw(0, onTuya(0));
  sockets.push(tuya);
  void Network.getIpAddressAsync()
    .catch(() => null)
    .then((ip) => {
      if (stopped || !ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip) || ip === '0.0.0.0') return;
      const ask = Buffer.from(askWhoIsThere(ip));
      for (const delay of [300, 2500, 6000, 12_000, 24_000]) {
        timers.push(
          setTimeout(() => {
            try {
              allowBroadcast(tuya);
            } catch {
              // pas encore liée
            }
            for (const to of ['255.255.255.255', ip.replace(/\.\d+$/, '.255')]) tuya.send(ask, undefined, undefined, TUYA_ASK_PORT, to);
          }, delay),
        );
      }
    });

  sockets.push(
    open(GOVEE_REPLY_PORT, (text, from) => {
      report(parseGoveeReply(text, from.address));
      heardUdp(new Uint8Array(Buffer.from(text)), from.address);
    }, () => {
      if (stopped) return;
      const sender = dgram.createSocket({ type: 'udp4' });
      sockets.push(sender);
      sender.on('error', () => undefined);
      // Plusieurs envois : l'UDP se perd (govee-local-api relance toutes les 10 s).
      sender.bind(0, () => {
        for (const delay of [0, 2000, 5000]) {
          timers.push(setTimeout(() => sender.send(GOVEE_PROBE, undefined, undefined, GOVEE_SCAN_PORT, GOVEE_MULTICAST), delay));
        }
      });
    }),
  );

  // mDNS : questions « réponse en direct » depuis un port quelconque, plus écoute du 5353 (réponses en multicast).
  const onMdns = (bytes: Uint8Array, from: RemoteInfo): void => {
    for (const d of mdnsDevices(parseMdns(bytes), from.address)) report(fromMdns(d));
  };
  sockets.push(openRaw(MDNS_PORT, onMdns));
  const query = Buffer.from(mdnsQuery(Object.keys(MDNS_SERVICES)));
  const mdns = openRaw(0, onMdns);
  sockets.push(mdns);
  for (const delay of [200, 1500, 4000]) {
    timers.push(setTimeout(() => mdns.send(query, undefined, undefined, MDNS_PORT, MDNS_ADDRESS), delay));
  }

  // Yeelight : M-SEARCH sur 1982, réponses en direct ; les lampes s'annoncent aussi d'elles-mêmes.
  const yee = open(0, (text) => {
    const info = parseYeelight(text);
    if (info) report(fromYeelight(info));
  });
  sockets.push(yee);
  for (const delay of [300, 2000]) {
    timers.push(setTimeout(() => yee.send(YEELIGHT_PROBE, undefined, undefined, YEELIGHT_DISCOVERY_PORT, YEELIGHT_MULTICAST), delay));
  }

  // LIFX : GetService en broadcast ; à chaque lampe qui répond, on demande son nom.
  const lifxNames = new Map<string, string>();
  const lifx = openRaw(0, (bytes, from) => {
    const reply = parseLifx([...bytes]);
    if (!reply) return;
    if (reply.type === LIFX_TYPE.StateService) {
      lifx.send(Buffer.from(lifxFrame(LIFX_TYPE.GetLabel, [], reply.mac)), undefined, undefined, LIFX_PORT, from.address);
      // Sans réponse à la demande de nom, on l'ajoute quand même.
      timers.push(setTimeout(() => report(fromLifx(reply, from.address, lifxNames.get(from.address))), 800));
    } else if (reply.type === LIFX_TYPE.StateLabel) {
      lifxNames.set(from.address, lifxLabel(reply.payload));
      seen.delete(fromLifx(reply, from.address).key);
      report(fromLifx(reply, from.address, lifxLabel(reply.payload)));
    }
  });
  sockets.push(lifx);
  const lifxProbe = (): void => {
    try {
      allowBroadcast(lifx);
    } catch {
      // pas encore liée
    }
    void subnetBroadcast().then((subnet) => {
      if (stopped) return;
      for (const t of ['255.255.255.255', ...(subnet ? [subnet] : [])]) {
        lifx.send(Buffer.from(lifxFrame(LIFX_TYPE.GetService)), undefined, undefined, LIFX_PORT, t);
      }
    });
  };
  for (const delay of [400, 2500]) timers.push(setTimeout(lifxProbe, delay));

  // WiZ : « registration » en broadcast (pywizlight), puis le nom du module de chaque lampe (ruban ou ampoule).
  const wizModules = new Map<string, string>();
  const wiz = open(0, (text, from) => {
    const reply = parseWizReply(text);
    if (!reply?.mac) return;
    if (reply.moduleName) {
      wizModules.set(from.address, reply.moduleName);
      seen.delete(fromWiz(reply.mac, from.address).key);
      report(fromWiz(reply.mac, from.address, reply.moduleName, reply.signed));
      return;
    }
    wiz.send(WIZ_SYSTEM_CONFIG, undefined, undefined, WIZ_PORT, from.address);
    timers.push(setTimeout(() => report(fromWiz(reply.mac!, from.address, wizModules.get(from.address), reply.signed)), 800));
  }, (s) => {
    allowBroadcast(s);
    void subnetBroadcast().then((subnet) => {
      if (stopped) return;
      for (const delay of [100, 1100, 2500, 4500]) {
        timers.push(
          setTimeout(() => {
            for (const t of ['255.255.255.255', ...(subnet ? [subnet] : [])]) s.send(WIZ_PROBE, undefined, undefined, WIZ_PORT, t);
          }, delay),
        );
      }
    });
  });
  sockets.push(wiz);

  // Kasa (protocole historique) : « get_sysinfo » chiffré en XOR, en broadcast sur 9999 (python-kasa).
  const kasaProbe = Buffer.from(kasaEncrypt(KASA_PROBE));
  sockets.push(
    openRaw(0, (bytes, from) => {
      const info = parseKasaReply(bytes);
      if (info) report(fromKasa(info, from.address));
    }),
  );
  const kasa = sockets[sockets.length - 1];
  for (const delay of [300, 2000, 4000]) {
    timers.push(
      setTimeout(() => {
        try {
          allowBroadcast(kasa);
        } catch {
          // pas encore liée
        }
        void subnetBroadcast().then((subnet) => {
          if (stopped) return;
          for (const t of ['255.255.255.255', ...(subnet ? [subnet] : [])]) kasa.send(kasaProbe, undefined, undefined, KASA_PORT, t);
        });
      }, delay),
    );
  }

  // Twinkly : 0x01 « discover » en broadcast sur 5555 (xled-docs).
  const twinkly = openRaw(0, (bytes, from) => {
    const r = parseTwinklyReply(bytes);
    if (r) report(fromTwinkly(r.name, from.address));
  });
  sockets.push(twinkly);
  for (const delay of [500, 2500]) {
    timers.push(
      setTimeout(() => {
        try {
          allowBroadcast(twinkly);
        } catch {
          // pas encore liée
        }
        void subnetBroadcast().then((subnet) => {
          if (stopped) return;
          for (const t of ['255.255.255.255', ...(subnet ? [subnet] : [])]) twinkly.send(Buffer.from(TWINKLY_PROBE), undefined, undefined, TWINKLY_PORT, t);
        });
      }, delay),
    );
  }

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    timers.forEach(clearTimeout);
    for (const s of sockets) {
      try {
        s.close();
      } catch {
        // déjà fermée
      }
    }
    sockets.length = 0;
    releaseMulticast();
  };
  timers.push(setTimeout(stop, durationMs));
  return stop;
}
