# Publication sur Google Play

Tout ce qu'il faut pour la fiche Play Store de **Universal LED Strip Remote** (« Télécommande Ruban LED » en français).

## Contenu de ce dossier

- `metadata/android/<langue>/` : titre (≤ 30 car.), description courte (≤ 80) et longue (≤ 4000) par langue, au format
  fastlane `supply` (`title.txt`, `short_description.txt`, `full_description.txt`). Référence : `fr-FR` et `en-US` ;
  les autres sont traduites depuis `en-US`
- `icon-512.png` : icône haute résolution (512 × 512) ; `feature-graphic.png` : bannière (1024 × 500), sans texte.
  Régénérées par `python3 tools/make_icon.py`
- Politique de confidentialité : https://guillaumerollando.github.io/led-strip-remote/privacy
- `screenshots/<langue>/` : captures brutes de l'appli ; `screenshots-store/<langue>/` : captures avec accroche, envoyées au store
