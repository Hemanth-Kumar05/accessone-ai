# Sign Kit source

`animations/`, `textToGloss.js`, `glossDictionary.js`, `hindiToGloss.js`, `signQueue.ts`,
`islVocabulary.ts` and `assets/signkit/ybot.glb` are copied from
https://github.com/mitarthpathak/yap-render (by Mitarth Pathak, Navneet Singh, Gaurav Soni,
Deep Panchal and Nooren Qureshi). `web/player.ts` is a port of its `AvatarPlayer.tsx`.

- That repository has no LICENSE file; get the authors' permission before shipping publicly.
- `ybot.glb` is Adobe Mixamo's Y Bot, used under the Mixamo license.

After editing `web/player.ts` or the animation tables, rebuild the WebView bundle:
`npm run build:signkit` (regenerates `generated/playerBundle.ts`).
