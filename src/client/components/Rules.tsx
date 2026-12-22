// The rules: short illustrated sections instead of one block of text. Port of rules_view.gd.
//
//   How to win      the four role cards, each with its goal
//   Your turn       three numbered steps
//   Range           a small table diagram and a worked example
//   Cards           every card with its art, type and effect
//   Good to know    the special rules, one line each
//   Characters      name, health and ability

import * as C from "../../shared/cards";
import * as Ch from "../../shared/characters";
import * as R from "../../shared/roles";
import * as Ev from "../../shared/events";
import { CardFace, CharacterCard, EventCard, RoleCard } from "./Cards";
import { shortText, typeBadge } from "../ui";

const labelled = (ids: string[]) => ids.map((id) => ({ id, label: C.SET_NAMES[id] }));
const CARD_SETS = labelled([C.SET_BASE, C.SET_DODGE_CITY, C.SET_GOLD_RUSH, C.SET_VALLEY, C.SET_ARMED]);
const CHARACTER_SETS = labelled([C.SET_BASE, C.SET_DODGE_CITY, C.SET_GOLD_RUSH, C.SET_WILD_WEST, C.SET_VALLEY, C.SET_ARMED]);
const EVENT_SETS = labelled([C.SET_HIGH_NOON, C.SET_FISTFUL, C.SET_WILD_WEST]);

export function Rules() {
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

      <Section title="Cards" intro="Brown cards are played once. Blue cards stay in front of you. Weapons replace your last one. Green cards can be used from your next turn. Orange cards are blue cards that run on Loads.">
        {CARD_SETS.map((set) => (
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

      <Section title="Events" intro="High Noon and A Fistful of Cards: a new event starts each time the turn comes back to the Sheriff, from the second round on, and lasts until the next one. Wild West Show: a new event starts each time a Diligenza or Wells Fargo is played.">
        {EVENT_SETS.map((set) => (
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

      <Section title="Loads (Armed & Dangerous)" intro="">
        <ul className="rules-notes">
          <li><b>Orange cards</b> come into play with 3 Loads. Using one costs the Loads shown on it; when the last one is gone, the card is discarded.</li>
          <li><b>Getting more</b> Each blue card you play gives 1 Load for one of your orange cards or your character, and so does each card you must discard at the end of your turn. No more than 4 on each.</li>
          <li><b>Upgrades</b> Some brown cards do more if you pay Loads when you play them. You are asked; the Loads come from your character first.</li>
        </ul>
      </Section>

      <Section title="Good to know" intro="">
        <ul className="rules-notes">
          <li><b>Out of health?</b> A Birra in your hand is drunk automatically to save you (not when only 2 players are left).</li>
          <li><b>Bounty</b> Whoever eliminates an Outlaw draws 3 cards.</li>
          <li><b>Friendly fire</b> A Sheriff who eliminates their own Deputy discards every card.</li>
          <li><b>Away from the table</b> After 60 seconds without a move, a bot plays for you until you act again.</li>
          <li><b>Dropped out?</b> Join the same table again with the same name and you get your seat back.</li>
        </ul>
      </Section>

      <Section title="Characters" intro="Each player picks one of two. It sets your health and gives one ability that is always on.">
        {CHARACTER_SETS.map((set) => (
          <div key={set.id}>
            <h4 className="rules-set">{set.label}</h4>
            {Ch.SET_CHARACTERS[set.id]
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
