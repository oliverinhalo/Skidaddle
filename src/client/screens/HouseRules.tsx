import { useState } from 'react';
import { HOUSE_RULES_LENGTH, type StateMsg } from '../../shared/protocol';
import { net } from '../net';
import { store } from '../platform';
import { Sheet } from '../ui/kit';

/** People play in the same places again, and a house has other rules than a park. */
const usual = (indoors: boolean) => `houseRules.${indoors ? 'in' : 'out'}`;

/** For the host, before the game. */
export function WriteHouseRules({ state: { game } }: { state: StateMsg }) {
  const [writing, setWriting] = useState(false);
  const { houseRules } = game;
  const { indoors } = game.settings;
  if (game.practice) return null;
  return (
    <>
      <button type="button" className="text-button more" onClick={() => setWriting(true)}>{houseRules ? 'Change house rules' : 'Write house rules'}</button>
      {writing && (
        <Sheet title="House rules" onClose={() => setWriting(false)}>
          <Writer was={houseRules || store.get(usual(indoors), '')} indoors={indoors} onDone={(text) => {
            net.send({ t: 'houseRules', text });
            store.set(usual(indoors), text.trim());
            setWriting(false);
          }} />
        </Sheet>
      )}
    </>
  );
}

function Writer({ was, indoors, onDone }: { was: string; indoors: boolean; onDone: (text: string) => void }) {
  const [text, setText] = useState(was);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onDone(text); }}>
      <label className="field">
        <span>Everyone can read this, before and during the game</span>
        <textarea rows={4} value={text} maxLength={HOUSE_RULES_LENGTH} autoFocus autoComplete="off" enterKeyHint="done"
          placeholder={indoors ? 'Not in the kitchen, and no locked doors.' : 'No bikes, and stay out of the shops. We meet at the gate.'}
          onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onDone(text);
          }} />
      </label>
      <button className="slab go">Save</button>
    </form>
  );
}

/** For everyone, before the game and during it. */
export const HouseRules = ({ state: { game } }: { state: StateMsg }) =>
  (game.houseRules ? <p className="house-rules"><b>House rules.</b> {game.houseRules}</p> : null);
