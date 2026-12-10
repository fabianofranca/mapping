// The avatar of a mention chip (stage #4537, decision 5): a circle in the person's drawing color with
// white initials, or the person's photo covering the circle once it is decoded.
import type { Context, SceneContext } from 'konva/lib/Context';
import { Circle as KonvaCircle } from 'konva/lib/shapes/Circle';
import type { Shape } from 'konva/lib/Shape';
import { Shape as KonvaShape } from 'konva/lib/Shape';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import type { RunPiece } from '../../model/components/richText';
import type { SceneTextRun } from '../../model/components/scene';
import { canvasFontFamily } from '../../model/components/fontFamily';

/** What the host knows about a person's photo: decoding, without one, failed, or the decoded bitmap. */
export type PersonPhotoResult =
  | { readonly state: 'loading' | 'none' | 'failed' }
  | { readonly state: 'ready'; readonly image: CanvasImageSource };

export type PersonPhotoResolver = (personId: string) => PersonPhotoResult;

/** The key a drawing cites a person's photo by, in the lists of keys that `refreshPackageImages` takes. */
export function personPhotoKey(personId: string): string {
  return `person-photo:${personId}`;
}

/** The initials' size against the circle's diameter. */
const INITIALS_RATIO = 0.45;
const INITIALS_COLOR = '#ffffff';
const AVATAR_LEFT = 2;

type Avatar = NonNullable<SceneTextRun['avatar']>;

function photoShape(
  image: CanvasImageSource,
  x: number,
  y: number,
  diameter: number,
): KonvaShape {
  const size = image as { width?: number; height?: number };
  const w = size.width !== undefined && size.width > 0 ? size.width : diameter;
  const h = size.height !== undefined && size.height > 0 ? size.height : diameter;
  // Cover: the larger scale fills the circle, the overflow is cut by the clip.
  const scale = Math.max(diameter / w, diameter / h);
  const dw = w * scale;
  const dh = h * scale;
  return new KonvaShape({
    name: 'mention-photo',
    x,
    y,
    width: diameter,
    height: diameter,
    sceneFunc(context: Context) {
      const ctx = context as SceneContext;
      ctx.save();
      ctx.beginPath();
      ctx.arc(diameter / 2, diameter / 2, diameter / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(image, (diameter - dw) / 2, (diameter - dh) / 2, dw, dh);
      ctx.restore();
    },
  });
}

function initialsShape(
  avatar: Avatar,
  run: SceneTextRun,
  x: number,
  y: number,
): KonvaText {
  return new KonvaText({
    name: 'mention-initials',
    x,
    y,
    width: avatar.diameter,
    height: avatar.diameter,
    align: 'center',
    verticalAlign: 'middle',
    text: avatar.initials,
    fontFamily: canvasFontFamily(run.fontFamily),
    fontStyle: '700',
    fontSize: avatar.diameter * INITIALS_RATIO,
    fill: INITIALS_COLOR,
    wrap: 'none',
  });
}

/**
 * The shapes of a chip's avatar, in paint order: the circle, then the photo or the initials. `resolve`
 * is asked only for a person with a photo file; `cited` collects the profile id (a photo that arrives
 * redraws the drawings that cite it).
 */
export function avatarShapes(
  piece: RunPiece,
  run: SceneTextRun,
  top: number,
  resolve: PersonPhotoResolver | undefined,
  cited: Set<string>,
): Shape[] {
  const avatar = run.avatar;
  if (!avatar || avatar.diameter <= 0) return [];
  const x = piece.x + AVATAR_LEFT;
  const y = top + (piece.height - avatar.diameter) / 2;
  const r = avatar.diameter / 2;
  const disc = new KonvaCircle({
    name: 'mention-avatar',
    x: x + r,
    y: y + r,
    radius: r,
    fill: avatar.color,
  });
  let photo: PersonPhotoResult = { state: 'none' };
  if (avatar.person !== '' && avatar.photo !== '') {
    cited.add(avatar.person);
    photo = resolve?.(avatar.person) ?? { state: 'loading' };
  }
  if (photo.state === 'ready')
    return [disc, photoShape(photo.image, x, y, avatar.diameter)];
  return [disc, initialsShape(avatar, run, x, y)];
}
