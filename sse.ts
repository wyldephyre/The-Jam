const requestClients = new Set<ReadableStreamDefaultController>();
const overlayClients = new Set<ReadableStreamDefaultController>();

const encoder = new TextEncoder();
const TICKET_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_TICKETS = 500;
const tickets = new Map<string, number>();

function add(set: Set<ReadableStreamDefaultController>, controller: ReadableStreamDefaultController): void {
  set.add(controller);
}

function remove(set: Set<ReadableStreamDefaultController>, controller: ReadableStreamDefaultController): void {
  set.delete(controller);
}

function send(set: Set<ReadableStreamDefaultController>, payload: string): void {
  const bytes = encoder.encode(payload);
  for (const controller of [...set]) {
    try {
      controller.enqueue(bytes);
    } catch {
      set.delete(controller);
    }
  }
}

export function addClient(controller: ReadableStreamDefaultController): void {
  add(requestClients, controller);
}

export function removeClient(controller: ReadableStreamDefaultController): void {
  remove(requestClients, controller);
}

export function addOverlayClient(controller: ReadableStreamDefaultController): void {
  add(overlayClients, controller);
}

export function removeOverlayClient(controller: ReadableStreamDefaultController): void {
  remove(overlayClients, controller);
}

export function requestClientCount(): number {
  return requestClients.size;
}

export function overlayClientCount(): number {
  return overlayClients.size;
}

export function broadcast(event: string, data: unknown): void {
  send(requestClients, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// Overlay listeners only learn that the now-playing line may have changed.
// Request bodies stay on the authenticated /api/events stream.
export function broadcastOverlay(): void {
  send(overlayClients, "event: overlay\ndata: {}\n\n");
}

function pruneTickets(now: number): void {
  for (const [ticket, expires] of tickets) {
    if (expires <= now) tickets.delete(ticket);
  }
}

export function issueEventTicket(): { ticket: string; expiresIn: number } {
  const now = Date.now();
  pruneTickets(now);
  while (tickets.size >= MAX_TICKETS) {
    const oldest = tickets.keys().next().value;
    if (oldest === undefined) break;
    tickets.delete(oldest);
  }
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const ticket = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  tickets.set(ticket, now + TICKET_TTL_MS);
  return { ticket, expiresIn: Math.floor(TICKET_TTL_MS / 1000) };
}

export function validEventTicket(ticket: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(ticket)) return false;
  const expires = tickets.get(ticket);
  if (!expires) return false;
  if (expires <= Date.now()) {
    tickets.delete(ticket);
    return false;
  }
  return true;
}

export function resetEventTickets(): void {
  tickets.clear();
}
