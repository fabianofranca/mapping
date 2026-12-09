// A viewer library whose `button` draws a 40×20 link box at (10, 5) pointing at the instance's `label` value
// (`action: { open: { $field: 'label' } }`), and a screen with one instance of it at (50, 60). The link box is on the
// screen at (60, 65) to (100, 85). RN4 of #4150.
import { loadLibrary } from '../../src/model/components/library';
import type { Screen } from '../../src/model/components/screen';
import { SAMPLE_FILES } from '../../viewer/samples/samples';

const LINK_BUTTON = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'button',
  name: 'Button',
  size: { width: 132, height: 44 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'frame',
        name: 'link',
        width: 40,
        height: 20,
        anchors: { left: 10, top: 5 },
        action: { open: { $field: 'label' } },
      },
    ],
  },
};

export const linkedLibrary = loadLibrary(
  SAMPLE_FILES.map((file) =>
    file.path === 'components/button.json'
      ? { path: file.path, text: JSON.stringify(LINK_BUTTON) }
      : file,
  ),
);

export const linkedScreen = (label: string): Screen => ({
  id: 's',
  name: 'S',
  width: 300,
  height: 200,
  background: '#FFFFFF',
  instances: [
    {
      id: 'i-link',
      typeId: 'button',
      box: { x: 50, y: 60, width: 132, height: 44 },
      values: { label },
    },
  ],
});
