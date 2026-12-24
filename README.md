# Lantern Sea

An endless dusk over still water. Paper lanterns rise past a low moon, and you can release your own, with a wish if you like.

Built with [three.js](https://threejs.org) and Vite. No model, texture, or audio files; everything is generated in code.

**Live:** https://rajadi00000.github.io/lantern-sea/

## Run locally

```bash
npm install
npm run dev
```

## Controls

- Click the water to release a lantern, or hold to release many
- Space or Enter releases one from the keyboard
- Write something in the field at the bottom and press **Release** to send it up with a lantern
- **Sound** (top right) turns on the generative ambience and chimes

## Deploy

Every push to `main` builds and deploys to GitHub Pages via `.github/workflows/deploy.yml`.
One-time setup: in the repo, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
