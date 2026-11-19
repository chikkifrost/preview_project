# Preset Library for Creative AI Studio

Camera, scene and colour presets that compile into structured prompts for video, still images, or a keyframe → video pair.

- [`preset-library/`](preset-library/): the prototype app and the framework-free library core. Start with its [README](preset-library/README.md).
- [`research/`](research/): teardown of Krea Seedance Studio's preset system, used as a structural reference only. `krea-presets.json` is Krea's own data, extracted for internal reference; none of it is used in our library.

```bash
cd preset-library
npm install
npm run dev   # http://localhost:5178
npm test
```
