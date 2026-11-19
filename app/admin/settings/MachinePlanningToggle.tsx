"use client";

import { Factory } from "lucide-react";
import { setMachinePlanning } from "./actions";
import { PlantSwitch } from "./PlantSwitch";

// One switch for the machines and planning work onto them — they serve one
// job, so they are turned on together and off together. Off, the machine
// boards and pages are gone; nothing is deleted. The Floor pages that record
// a department (Welding, Shot Blast, Painting, the panels' Bending and
// Painting) stay either way: their lines are where that work is recorded,
// and they carry no machine board.

export function MachinePlanningToggle({ initialOn }: { initialOn: boolean }) {
  return (
    <PlantSwitch
      icon={Factory}
      title="Machine planning"
      description="The machines with their times per piece, the machine boards on the Floor, and which machine each line is on — one switch for all of it. The Floor's lines to record on and the Shifts tab stay either way."
      rowTitle="Plan the work onto machines"
      rowHint="Off: no machine boards and no machine pages."
      initialOn={initialOn}
      action={setMachinePlanning}
      onText="Machine planning is on."
      offText="Machine planning is off."
      whileOn={[
        "The Floor lists Fabrication and Punching, with their machines",
        "Admin Tools lists Machines & Lines",
        "Fabrication's Floor page shows its machine board over its lines; Punching's is its machine board",
        "The assistant puts the lines on the machines",
        "The printable machine sheets are available",
      ]}
      whileOff={[
        "The machine boards are gone, and so is Machines & Lines — the Floor keeps the departments that record on it",
        "Fabrication's Floor page keeps its lines only; Punching's is gone (it is recorded on the Plan Tracker)",
        "The dashboard drops machine downtime",
        "Assignments already made stay saved and come back when you turn it on",
      ]}
    />
  );
}
