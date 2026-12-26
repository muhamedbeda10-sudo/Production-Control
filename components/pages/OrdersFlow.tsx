"use client";

import { Button, FlowChart } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { OrderFlow } from "@/lib/domain/orderFlow";

/** Where the orders of the list stand and what holds them (#1318): a name pressed leaves its own orders in the table. */
export default function OrdersFlow({ flow, line, open, orders, onOpen }: { flow: OrderFlow; line: ProductLine; /** The name pressed; "" = none. */ open: string; /** How many orders it has. */ orders: number; onOpen: (id: string) => void }) {
  const picked = flow.nodes.find((n) => n.id === open);
  return (
    <div className="new-flow">
      <FlowChart title={flow.title} columns={[line === "TR" ? "Size" : "Product", "Held at", "By"]} nodes={flow.nodes} links={flow.links} noun={{ one: "order", other: "orders" }} open={open || null} height={320}
        onOpen={(id) => onOpen(open === id ? "" : id)} note="Red = the station with the most late orders, amber = one with a late order. Press a name for its orders." />
      {picked && <p><b>{picked.name}: {formatFigure(orders)} {orders === 1 ? "order" : "orders"}</b> <Button variant="quiet" onClick={() => onOpen("")}>Show them all</Button></p>}
    </div>
  );
}
