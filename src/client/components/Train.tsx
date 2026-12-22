// The Great Train Robbery: the line of Stations, with the Locomotive and its Railcars under them.
// Each Railcar stands at the Station whose cost takes it; those still on their way in wait on the left.

import * as C from "../../shared/cards";
import type { Card } from "../../shared/cards";
import type { View } from "../../shared/game";
import { cardArt, trainArt } from "../ui";
import { zoomOf } from "./CardZoom";

export function Train({ train, onStation, onCar, onLoco }: {
  train: NonNullable<View["train"]>;
  onStation: (id: string) => void;
  onCar: (card: Card) => void;
  onLoco: () => void;
}) {
  const waiting = Math.max(0, train.cars.length - train.pos);
  const cells = Array.from({ length: waiting + train.stations.length }, (_, i) => i - waiting);
  return (
    <div className="train" aria-label="The train">
      {cells.map((at) => {
        const station = train.stations[at];
        const car = train.cars[train.pos - 1 - at];
        return (
          <div className={`train-cell ${at < 0 ? "waiting" : ""}`} key={at}>
            {station ? (
              <button className="station" data-zoom={zoomOf("train", station)} onClick={() => onStation(station)} title={`${C.STATIONS[station].name}: ${C.STATIONS[station].cost}`}>
                <small>{C.STATIONS[station].name}</small>
                <b className={/[♥♦]/.test(C.STATIONS[station].short) ? "red" : ""}>{C.STATIONS[station].short}</b>
              </button>
            ) : <span className="station none" />}
            {at === train.pos ? (
              <button className="train-car loco" data-zoom={zoomOf("train", train.loco)} onClick={onLoco} title={C.LOCOMOTIVES[train.loco].name} aria-label={`Locomotive: ${C.LOCOMOTIVES[train.loco].name}`} style={{ backgroundImage: `url(${trainArt(train.loco)})` }} />
            ) : car ? (
              <button className="train-car" data-zoom={zoomOf("card", car)} onClick={() => onCar(car)} title={`${C.displayName(car.kind)}: ${C.rulesText(car.kind)}`} aria-label={C.displayName(car.kind)} style={{ backgroundImage: `url(${cardArt(car.kind)})` }} />
            ) : <span className="train-car empty" />}
          </div>
        );
      })}
    </div>
  );
}
