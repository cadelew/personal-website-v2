/**
 * Prepares scenes off the main thread, so scrolling and animation never wait.
 *
 * In:  { type: 'scenes', scenes }          once, the decoded ink maps
 *      { type: 'grid', id, grid, shapes }  whenever the character grid changes
 * Out: { id, index, cells, blur }          one message per scene
 */
import { prepareScene } from './sampler.js';

let scenes = [];

self.onmessage = ({ data }) => {
  if (data.type === 'scenes') {
    scenes = data.scenes;
    return;
  }
  scenes.forEach((scene, index) => {
    const { cells, blur } = prepareScene(scene, data.grid, data.shapes);
    self.postMessage({ id: data.id, index, cells, blur }, [cells.buffer, blur.buffer]);
  });
};
