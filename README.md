# Caden Lewis — Three.js Portfolio Starter

A fast, static portfolio starter built with Vite and Three.js. The GPU hero is a model of an
NVIDIA Rubin (VR200-class) package, built to match NVIDIA's published package renders and the
publicly announced architecture:

- an organic substrate carrying a CoWoS-L class silicon interposer
- two reticle-scale compute dies mirrored about the package centreline, joined by a
  die-to-die link and presented as one GPU
- eight HBM4 stacks — four per die, two per die edge — for 288 GB at ~13 TB/s
- HBM PHY along the die edges facing the stacks, NVLink 6 PHY on the outer edges, and an
  L2/crossbar band through each die

The centre floorplan carries a restrained six-second compute wave, while motion elsewhere is
limited to a subtle whole-package float and mouse-driven tilt. The scene also uses responsive
camera framing, capped pixel density, offscreen/background animation pausing, and a static frame
under `prefers-reduced-motion`.

SM/GPC counts and the block sizes inside the compute region are **not** public — those are drawn
to be structurally plausible and are not a real floorplan.

## Local development

Use Node.js 22 or another version supported by your installed Vite release.

```bash
npm install
npm run dev
```

Open the local URL shown by Vite.

Production check:

```bash
npm run build
npm run preview
```

## Deploy to GitHub Pages

### One-time setup

1. Push this repo to GitHub (for example `github.com/cadelew/personal-website-v2`).
2. In the repo, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. If this is your main portfolio site, rename the repo to `cadelew.github.io` so it deploys to `https://cadelew.github.io/`.  
   If you keep a project repo name instead, it deploys to `https://cadelew.github.io/personal-website-v2/`.

### Deploy

Every push to `main` runs `.github/workflows/deploy.yml` and publishes the built `dist/` folder.

You can also deploy manually from the **Actions** tab → **Deploy portfolio to GitHub Pages** → **Run workflow**.

Local production check before pushing:

```bash
npm run build
npm run preview
```

The workflow sets `VITE_BASE_PATH` automatically for both:

- `https://USERNAME.github.io/`
- `https://USERNAME.github.io/REPOSITORY/`

## Add or update projects

Edit `src/projects.js` only. Each entry needs:

- `categories` — any of `ai`, `systems`, `products`, `education`
- `title`, `description`, `tags`
- `links` — `{ type: "demo" | "devpost" | "github", href, label }`

Save the file and refresh locally. Cards re-render automatically; numbering and filters update on their own.

## First edits to make

- Update links and email addresses in `index.html`.
- Add projects in `src/projects.js`.
- Replace the placeholder writing link when the Rejoin article is published.
- Update expected graduation date if needed.
- Change colors in `src/styles.css`.
- Adjust GPU geometry and animation in `src/gpu-scene.js`.

## Performance notes

The heavy visual work stays inside one WebGL canvas. Repeated compute regions use `InstancedMesh`, and the moving activity particles use a single shader-driven `Points` system. JavaScript updates the scene rotation and one time uniform per rendered frame rather than moving hundreds of DOM elements.
