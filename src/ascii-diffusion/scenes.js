/**
 * Banner scenes. `source`, `ink`, and `crop` are read by scripts/build-scenes.mjs;
 * the rest is read by the browser.
 *
 *   ink    recipe in build-scenes.mjs that turns the photo into an ink map
 *   crop   part of the photo to keep, as fractions of its size
 *   fade   fraction of the picture that dissolves at a side where the subject
 *          runs out of frame
 */
export const scenes = [
  {
    id: 'campanile',
    label: 'campanile, uc berkeley',
    alt: 'The top of Sather Tower, the Campanile, centered against an empty sky.',
    source: 'photos/campanile.jpg',
    image: '/scenes/campanile.png',
    ink: 'campanile',
    crop: { left: 0.36, top: 0.03, width: 0.28, height: 0.97 },
    fade: { bottom: 0.04 },
  },
  {
    id: 'golden-gate',
    label: 'golden gate, san francisco',
    alt: 'The Golden Gate Bridge, with both towers and the main cables.',
    source: 'photos/golden-gate.jpg',
    image: '/scenes/golden-gate.png',
    ink: 'goldenGate',
    crop: { left: 0, top: 0.01, width: 1, height: 0.93 },
    fade: { left: 0.1, right: 0.06, bottom: 0.1 },
  },
  {
    id: 'mavericks',
    label: 'mavericks, half moon bay',
    alt: 'A surfer under the curling lip of a towering wave.',
    source: 'photos/mavericks.jpg',
    image: '/scenes/mavericks.png',
    ink: 'mavericks',
    crop: { left: 0.08, top: 0.01, width: 0.92, height: 0.93 },
    fade: { left: 0.14, right: 0.08, bottom: 0.16 },
  },
  {
    id: 'huntington-beach',
    label: 'huntington beach pier',
    alt: 'Huntington Beach Pier over the water, with its lifeguard tower and a breaking wave.',
    source: 'photos/huntington-beach.jpg',
    image: '/scenes/huntington-beach.png',
    ink: 'huntington',
    crop: { left: 0.2, top: 0.18, width: 0.8, height: 0.72 },
    fade: { left: 0.06, right: 0.08, bottom: 0.08 },
  },
  {
    id: 'mission-beach',
    label: 'mission beach, san diego',
    alt: 'The Mission Beach Giant Dipper roller coaster, with palms and a striped carousel.',
    source: 'photos/mission-beach.jpg',
    image: '/scenes/mission-beach.png',
    ink: 'mission',
    crop: { left: 0, top: 0.08, width: 1, height: 0.92 },
    fade: { left: 0.06, bottom: 0.06 },
  },
];
