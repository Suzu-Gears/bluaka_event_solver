import { Item } from '../model/types';
import { isEventPt } from './format';
import eventPtIcon from '../assets/event-pt.svg';

/** アイテム名の前の印。イベントPt はゲームの絵に寄せて描いたアイコン、ほかはアイテムの色の丸 */
export default function ItemDot({ item }: { item: Item | undefined }) {
  return isEventPt(item) ? (
    <img className="dot dot-icon" src={eventPtIcon} alt="" />
  ) : (
    <span className="dot" />
  );
}
