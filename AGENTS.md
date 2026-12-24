# Repository Guidelines

## Project Structure & Module Organization

- `shared/` contains the code used by both deployments: navigation and 3D rendering (`nav-app.js`), pure navigation logic (`nav-logic.js`), road geometry (`road-math.js`), styles, TTS helpers, version metadata, and assets under `img/`, `models/`, and `tex/`.
- `local/` contains the GPS-backed development page and `server.py`, which serves shared assets, `/pos`, `/tts`, and `/config.js`.
- `cf/` contains the Cloudflare Worker page, splash page, build script, and deployment script. `cf/build.py` generates the ignored `cf/worker.js` bundle.
- `tests/` contains standalone Node.js tests for TTS token generation, navigation logic, road geometry, and secret scanning.

## Build, Test, and Development Commands

Run the focused checks from the repository root:

```bash
node tests/test_gec.mjs
node tests/test_road.mjs
node tests/test_road_geometry.mjs
node tests/test_nav_logic.mjs
node tests/test_secrets.mjs
```

Build the Worker bundle with `python3 cf/build.py`. For local browser work, copy `.env.example` to `.env`, set `AMAP_KEY` and `AMAP_SECURITY_CODE`, then run `python3 local/server.py` and open `http://127.0.0.1:8000`. The local server reads position data from gpsd. Deploy only after rebuilding with `python3 cf/deploy.py` and confirming the required Cloudflare credentials are available.

## Coding Style & Naming Conventions

Use two-space indentation in JavaScript and four spaces in Python. Keep browser modules in plain JavaScript compatible with the existing global/module-loading approach. Use `camelCase` for JavaScript variables and functions, `UPPER_SNAKE_CASE` for constants, and `snake_case` for Python helpers. Preserve the shared/local/Worker asset paths and keep generated `cf/worker.js` out of commits. Match the existing semicolon and quote style in the file being edited.

## Testing Guidelines

Tests are executable `.mjs` files using Node’s built-in runtime, with assertions implemented directly in each file. Add or update a focused test when changing navigation, geometry, TTS, or configuration behavior. Run all five commands above before submitting a change. UI changes should also be checked in a browser in landscape mode, including the simulated local flow when applicable.

## Commit & Pull Request Guidelines

Use concise, imperative commit subjects that describe the user-visible or technical change, such as `Fix ...` or `Smooth ...`. Keep unrelated changes separate. Pull requests should explain the behavior changed, identify validation commands, link an issue when one exists, and include screenshots or a short recording for visual or layout changes. Mention any required runtime configuration or deployment step.

## Security & Configuration

Never commit real AMap keys, security codes, or generated `cf/worker.js`. Use `.env` locally and runtime Worker bindings for secrets. Run `node tests/test_secrets.mjs` before committing configuration-related changes.
