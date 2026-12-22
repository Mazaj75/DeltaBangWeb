// The rules: short illustrated sections instead of one block of text. Port of rules_view.gd.
//
//   How to win      the four role cards, each with its goal
//   Your turn       three numbered steps
//   Range           a small table diagram and a worked example
//   Cards           every card with its art, type and effect
//   Good to know    the special rules, one line each
//   Characters      name, health and ability

import { useRef, useState } from "react";
import * as C from "../../shared/cards";
import * as Ch from "../../shared/characters";
import * as R from "../../shared/roles";
import * as Ev from "../../shared/events";
import * as F from "../../shared/feats";
import { CardFace, CharacterCard, EventCard, RoleCard } from "./Cards";
import { shortText, typeBadge } from "../ui";

/** The sets that have something to show, so a new expansion turns up here by itself. */
const setsWith = (has: (set: string) => boolean) => C.ALL_SETS.filter(has).map((id) => ({ id, label: C.SET_NAMES[id] }));
const CARD_SETS = setsWith((set) => Object.keys(C.CARDS).some((kind) => C.setOf(kind) === set));
const CHARACTER_SETS = setsWith((set) => set in Ch.SET_CHARACTERS || set === C.SET_LEGENDS);
const EVENT_SETS = setsWith((set) => Ev.eventsOf(set).length > 0);
const CARD_FILTERS = setsWith((set) => [...CARD_SETS, ...EVENT_SETS].some((s) => s.id === set) || set === C.SET_LEGENDS);

type List = "cards" | "characters";

export function Rules() {
  // The cards and the characters are two lists, each with a filter of its own.
  const [filter, setFilter] = useState("");
  const [who, setWho] = useState("");
  const lists = { cards: useRef<HTMLDivElement>(null), characters: useRef<HTMLDivElement>(null) };
  const only = (sets: { id: string; label: string }[], pick = filter) => sets.filter((s) => !pick || s.id === pick);
  // To the top of a list: after a new choice, what was on the screen may be gone.
  const show = (list: List) => requestAnimationFrame(() => lists[list].current?.scrollIntoView({ block: "start" }));
  const bar = (list: List, sets: { id: string; label: string }[], picked: string, pick: (id: string) => void) => (
    <div className="rules-filter">
      <div className="rules-lists">
        {(["cards", "characters"] as const).map((l) => (
          <button key={l} className={l === list ? "active" : ""} aria-current={l === list} onClick={() => show(l)}>{l === "cards" ? "Cards" : "Characters"}</button>
        ))}
      </div>
      <div className="rules-sets" role="group" aria-label={`Show the ${list} of`}>
        {[{ id: "", label: "All" }, ...sets].map((o) => (
          <button key={o.id} className={picked === o.id ? "active" : ""} aria-pressed={picked === o.id} onClick={() => { pick(o.id); show(list); }}>{o.label}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="rules">
      <Section title="How to win" intro="Everyone gets a secret role. Only the Sheriff's is shown to all.">
        <div className="rules-roles">
          {Object.keys(R.NAMES).map((role) => (
            <div className="rules-role" key={role}>
              <RoleCard role={role} width={64} />
              <div>
                <span className="badge" style={{ background: `var(--role-${role})` }}>{R.displayName(role).toUpperCase()}</span>
                <p>{R.goal(role)}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Your turn" intro="Three steps, every turn.">
        <div className="rules-steps">
          {[
            ["Draw", "Take 2 cards from the deck."],
            ["Play", "Play as many cards as you like. Only one Bang! per turn, unless you hold a Volcanic."],
            ["End", "End your turn. If you hold more cards than your health, discard down to it."],
          ].map(([title, text], i) => (
            <div className="rules-step" key={title}>
              <span className="step-number">{i + 1}</span>
              <div>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="muted mouse-only">Hold Ctrl and point at a card to enlarge it.</p>
      </Section>

      <Section title="Range: who can you shoot?" intro="Distance is counted in seats around the table, the shorter way. Players who are out don't count.">
        <div className="rules-range">
          <DistanceDiagram />
          <div>
            <p>
              Your <b>weapon's range</b> must reach the target's <b>distance</b>. With no weapon you have a revolver: range 1.
            </p>
            <div className="example">
              <b>Example.</b> Jinx sits 2 seats away. With the revolver (range 1) you can't shoot her. Equip a <b>Schofield</b> (range 2), or a{" "}
              <b>Mirino</b> (you see everyone 1 closer), and you can.
            </div>
            <p>
              A <b>Mustang</b> works the other way: everyone sees <i>you</i> 1 farther away.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Good to know" intro="">
        <ul className="rules-notes">
          <li><b>Out of health?</b> A Birra in your hand is drunk automatically to save you (not when only 2 players are left).</li>
          <li><b>Bounty</b> Whoever eliminates an Outlaw draws 3 cards.</li>
          <li><b>Shadow-Gunslingers</b> With this variant on, eliminated players come back for each of their turns with no life points, 2 cards and their abilities, then leave again. A Renegade joins the side with more roles face up, the Outlaws on a tie.</li>
          <li><b>Friendly fire</b> A Sheriff who eliminates their own Deputy discards every card.</li>
          <li><b>Away from the table</b> After 60 seconds without a move, a bot plays for you until you act again.</li>
          <li><b>Dropped out?</b> Join the same table again with the same name and you get your seat back.</li>
        </ul>
      </Section>

      <div className="rules-list" ref={lists.cards}>
      {bar("cards", CARD_FILTERS, filter, setFilter)}

      {only(CARD_SETS).length > 0 ? (
      <Section title="Cards" intro="Brown cards are played once. Blue cards stay in front of you. Weapons replace your last one. Green cards can be used from your next turn. Orange cards are blue cards that run on Loads.">
        {only(CARD_SETS).map((set) => (
          <div key={set.id}>
            <h4 className="rules-set">{set.label}</h4>
            <div className="rules-cards">
              {Object.keys(C.CARDS)
                .filter((kind) => C.setOf(kind) === set.id)
                .map((kind) => {
                  const badge = typeBadge(kind);
                  return (
                    <div className="rules-card" key={kind}>
                      <CardFace card={{ id: -1, kind }} width={62} className="zoomable" />
                      <div>
                        <div className="rules-card-head">
                          <strong>{C.displayName(kind)}</strong>
                          <span className="badge small" style={{ background: badge.color }}>{badge.text}</span>
                          {C.cost(kind) ? <span className="badge small gold">{C.cost(kind)} GOLD</span> : null}
                        </div>
                        <p>{shortText(kind)}</p>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </Section>
      ) : null}

      {only(EVENT_SETS).length > 0 ? (
      <Section title="Events" intro="High Noon and A Fistful of Cards: a new event starts each time the turn comes back to the Sheriff, from the second round on, and lasts until the next one. Wild West Show: a new event starts each time a Diligenza or Wells Fargo is played.">
        {only(EVENT_SETS).map((set) => (
          <div key={set.id}>
            <h4 className="rules-set">{set.label}</h4>
            <div className="rules-cards">
              {Ev.eventsOf(set.id).map((id) => (
                <div className="rules-card" key={id}>
                  <EventCard id={id} width={62} />
                  <div>
                    <div className="rules-card-head"><strong>{Ev.nameOf(id)}</strong></div>
                    <p>{Ev.textOf(id)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Section>
      ) : null}

      {!filter || filter === C.SET_TRAIN ? (
      <Section title="The train (The Great Train Robbery)" intro="">
        <ul className="rules-notes">
          <li><b>The line</b> As many Stations as players, and a Locomotive with 3 Railcars behind it. It moves on 1 Station at the start of each of the Sheriff's turns.</li>
          <li><b>Taking a Railcar</b> Once in your turn, pay what the Station asks to take the Railcar standing there. You can pay from your hand or with cards in front of you.</li>
          <li><b>Advancing</b> Just before that you may move the train 1 Station for free, but then you must take a Railcar.</li>
          <li><b>Railcars</b> count as blue cards. Panico! and the like can take them, but they never go into a hand: they go in front of whoever takes them.</li>
          <li><b>End of the Line</b> When the Locomotive passes the last Station, its effect hits everyone. Then it is turned over and a new line is laid out.</li>
          {Object.values(C.LOCOMOTIVES).map((l) => <li key={l.name}><b>{l.name}</b> {l.text}</li>)}
          {Object.values(C.STATIONS).map((s) => <li key={s.name}><b>{s.name}</b> {s.cost}.</li>)}
        </ul>
      </Section>
      ) : null}
      {!filter || filter === C.SET_ARMED ? (
      <Section title="Loads (Armed & Dangerous)" intro="">
        <ul className="rules-notes">
          <li><b>Orange cards</b> come into play with 3 Loads. Using one costs the Loads shown on it; when the last one is gone, the card is discarded.</li>
          <li><b>Getting more</b> Each blue card you play gives 1 Load for one of your orange cards or your character, and so does each card you must discard at the end of your turn. No more than 4 on each.</li>
          <li><b>Upgrades</b> Some brown cards do more if you pay Loads when you play them. You are asked; the Loads come from your character first.</li>
        </ul>
      </Section>
      ) : null}

      {!filter || filter === C.SET_LEGENDS ? (
      <Section title="Feats (Legends)" intro="Perform a Feat to put your Fame tokens on it. With none left, you become a Legend.">
        <ul className="rules-notes">
          {F.ALL.map((kind) => <li key={kind}><b>{F.nameOf(kind)}</b> {F.textOf(kind)}</li>)}
        </ul>
      </Section>
      ) : null}

      </div>

      <div className="rules-list" ref={lists.characters}>
      {bar("characters", CHARACTER_SETS, who, setWho)}
      <Section title="Characters" intro="Each player picks one of two. It sets your health and gives one ability that is always on.">
        {only(CHARACTER_SETS, who).map((set) => (
          <div key={set.id}>
            <h4 className="rules-set">{set.label}</h4>
            {(Ch.SET_CHARACTERS[set.id] ?? Ch.legendIds())
              .map((id) => (
                <div className="rules-character" key={id}>
                  <CharacterCard character={id} width={64} />
                  <span className="badge hp">{Ch.baseHp(id)} HP</span>
                  <p>
                    <b>{Ch.displayName(id)}</b> {Ch.cardText(id)}
                  </p>
                </div>
              ))}
          </div>
        ))}
      </Section>
      </div>
    </div>
  );
}

function Section({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <section className="rules-section">
      <h3>{title}</h3>
      {intro ? <p className="muted">{intro}</p> : null}
      {children}
    </section>
  );
}

/** Six seats around a table: YOU at the bottom, every other seat marked with its distance. */
function DistanceDiagram() {
  const seats = 6;
  const w = 220;
  const h = 170;
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2 - 24;
  const ry = h / 2 - 22;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="distance-diagram" aria-label="Distances around a table of six">
      <ellipse cx={cx} cy={cy} rx={rx - 14} ry={ry - 12} fill="var(--felt)" stroke="var(--wood)" strokeWidth={4} />
      {Array.from({ length: seats }, (_, i) => {
        const a = Math.PI / 2 + (2 * Math.PI * i) / seats;
        const x = cx + Math.cos(a) * rx;
        const y = cy + Math.sin(a) * ry;
        const me = i === 0;
        const d = Math.min(i, seats - i);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={19} fill={me ? "var(--highlight)" : "var(--seat)"} stroke="var(--ink)" strokeWidth={2} />
            <text x={x} y={y + (me ? 4 : 6)} textAnchor="middle" fontSize={me ? 11 : 17} fill="var(--ink)" fontWeight="bold">
              {me ? "YOU" : d}
            </text>
            {i === 2 ? (
              <text x={x} y={y - 24} textAnchor="middle" fontSize={13} fill="var(--paper)">
                Jinx
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
