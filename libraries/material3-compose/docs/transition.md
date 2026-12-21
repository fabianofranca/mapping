# Transition

How one screen moves to another. It is an **arrow** type: annotate an arrow between two screens with it, pick the `kind` and the arrow takes the look of that Material 3 transition pattern. The type has no component and no code: it documents the navigation, it does not build UI.

Annotation type: `transition` (Flow layer). It applies to arrows only.

The arrow's name is its label. The direction is the arrow's: a back navigation points to the parent screen.

## Fields

| Key    | Label | Type | Required | Options                                                                         | Default            | Description                                             |
| ------ | ----- | ---- | -------- | ------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------- |
| `kind` | kind  | enum | no       | `forward-backward`, `container-transform`, `lateral`, `top-level`, `enter-exit` | `forward-backward` | The Material 3 transition pattern the arrow stands for. |

## Look per kind

The look uses the library's color tokens, read in the drawing mode of the arrow (light or dark).

| `kind`                | kind                | End              | Color       | Pattern                                                          |
| --------------------- | ------------------- | ---------------- | ----------- | ---------------------------------------------------------------- |
| `forward-backward`    | forward-backward    | `arrow`          | `primary`   | Shared axis: a step forward or back along the navigation.        |
| `container-transform` | container-transform | `hollow-diamond` | `primary`   | A container grows into the next screen (a card into its detail). |
| `lateral`             | lateral             | `open-arrow`     | `tertiary`  | Peers swapped side by side (tabs, a pager).                      |
| `top-level`           | top-level           | `dot`            | `secondary` | A switch between top-level destinations (fade through).          |
| `enter-exit`          | enter-exit          | `arrow`          | `outline`   | An element that appears or disappears (fade in, fade out).       |

## Compose

Reference: the Material 3 transition patterns, <https://m3.material.io/styles/motion/transitions/transition-patterns>. There is no `symbol` to instantiate: each kind points to the Compose animation API that implements it.

| `kind`                | kind                |
| --------------------- | ------------------- |
| `forward-backward`    | forward-backward    |
| `container-transform` | container-transform |
| `lateral`             | lateral             |
| `top-level`           | top-level           |
| `enter-exit`          | enter-exit          |

## Examples

- **Forward**: kind=forward-backward
- **Container transform**: kind=container-transform
- **Lateral**: kind=lateral
- **Top level**: kind=top-level
- **Enter and exit**: kind=enter-exit

## Fidelity

Reference: Material 3 transition patterns (see Compose above) and Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff`. 1 dp = 1 component unit; the container density converts to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The type draws no component: only the arrow's line, end and color change, and the colors come from the specialization tokens (`tokens`, in the `light` and `dark` modes). The pattern names and the Compose APIs are those of the page above; the motion durations and easings are not modeled.
