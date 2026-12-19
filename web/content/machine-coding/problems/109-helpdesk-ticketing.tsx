import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Helpdesk Ticketing System";
export const summary = "Design a helpdesk where tickets move through an explicit state machine, agents with skills and capacity receive work through pluggable assignment strategies, and per-priority SLA deadlines are tracked on an injected clock with automatic escalation.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "State Machine, Assignment Strategy, SLA Escalation";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

enum Priority {
    LOW, NORMAL, HIGH, URGENT;

    Priority next() { return this == URGENT ? URGENT : values()[ordinal() + 1]; }
}

enum TicketStatus { OPEN, ASSIGNED, IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED, REOPENED }

enum AssignOutcome { ASSIGNED, AGENT_FULL, NOT_ASSIGNABLE, NO_AGENT }

enum SlaEventType {
    FIRST_RESPONSE_AT_RISK(true), FIRST_RESPONSE_BREACHED(true),
    RESOLUTION_AT_RISK(false), RESOLUTION_BREACHED(false);

    private final boolean firstResponse;
    SlaEventType(boolean firstResponse) { this.firstResponse = firstResponse; }
    boolean isFirstResponse() { return firstResponse; }
}

class IllegalTransitionException extends RuntimeException {
    IllegalTransitionException(String message) { super(message); }
}

// The clock is injected everywhere, so tests and demos never sleep.
interface Clock { long now(); }

class ManualClock implements Clock {
    private final AtomicLong millis = new AtomicLong(0);
    public long now() { return millis.get(); }
    void advanceMinutes(long minutes) { millis.addAndGet(minutes * SlaPolicy.MINUTE); }
}

// The legal-transition table. Anything not listed here is rejected.
final class TicketStateMachine {
    private static final Map<TicketStatus, Set<TicketStatus>> ALLOWED = new EnumMap<>(TicketStatus.class);

    static {
        allow(TicketStatus.OPEN, TicketStatus.ASSIGNED);
        allow(TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS, TicketStatus.OPEN);
        allow(TicketStatus.IN_PROGRESS, TicketStatus.WAITING_ON_CUSTOMER, TicketStatus.RESOLVED, TicketStatus.OPEN);
        allow(TicketStatus.WAITING_ON_CUSTOMER, TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED);
        allow(TicketStatus.RESOLVED, TicketStatus.CLOSED, TicketStatus.REOPENED);
        allow(TicketStatus.CLOSED);
        allow(TicketStatus.REOPENED, TicketStatus.ASSIGNED);
    }

    private TicketStateMachine() {}

    private static void allow(TicketStatus from, TicketStatus... to) {
        Set<TicketStatus> targets = EnumSet.noneOf(TicketStatus.class);
        targets.addAll(Arrays.asList(to));
        ALLOWED.put(from, targets);
    }

    static boolean canTransition(TicketStatus from, TicketStatus to) {
        return ALLOWED.get(from).contains(to);
    }

    static Set<TicketStatus> allowedFrom(TicketStatus from) {
        return Collections.unmodifiableSet(ALLOWED.get(from));
    }
}

class SlaPolicy {
    static final long MINUTE = 60_000L;
    private final Map<Priority, long[]> windows = new EnumMap<>(Priority.class);

    SlaPolicy() {
        windows.put(Priority.URGENT, new long[]{10 * MINUTE, 60 * MINUTE});
        windows.put(Priority.HIGH, new long[]{30 * MINUTE, 240 * MINUTE});
        windows.put(Priority.NORMAL, new long[]{120 * MINUTE, 1440 * MINUTE});
        windows.put(Priority.LOW, new long[]{480 * MINUTE, 4320 * MINUTE});
    }

    long firstResponseWindow(Priority p) { return windows.get(p)[0]; }
    long resolutionWindow(Priority p) { return windows.get(p)[1]; }
    // A deadline is "at risk" once 80 percent of its window has elapsed.
    long atRiskOffset(long window) { return window * 4 / 5; }
}

class Agent {
    private final String id;
    private final int capacity;
    private final Set<String> skills;
    private int active = 0;

    Agent(String id, int capacity, String... skills) {
        this.id = id;
        this.capacity = capacity;
        this.skills = new HashSet<>(Arrays.asList(skills));
    }

    String getId() { return id; }
    int getCapacity() { return capacity; }
    boolean hasSkill(String skill) { return skills.contains(skill); }
    synchronized int getActive() { return active; }
    synchronized boolean hasCapacity() { return active < capacity; }

    // Check and increment in one monitor, so two assigners can never take the last slot.
    synchronized boolean tryReserve() {
        if (active >= capacity) return false;
        active++;
        return true;
    }

    synchronized void release() { if (active > 0) active--; }
}

class Comment {
    final long at;
    final String author;
    final String text;
    final boolean byAgent;

    Comment(long at, String author, String text, boolean byAgent) {
        this.at = at;
        this.author = author;
        this.text = text;
        this.byAgent = byAgent;
    }
}

class AuditEntry {
    final long at;
    final String actor;
    final String action;

    AuditEntry(long at, String actor, String action) {
        this.at = at;
        this.actor = actor;
        this.action = action;
    }

    String format() { return "t+" + (at / SlaPolicy.MINUTE) + "m " + actor + ": " + action; }
}

// Lock order everywhere: Ticket monitor first, then at most one Agent monitor at a time.
// Agent never calls back into Ticket, so the two locks can never be taken in opposite order.
class Ticket {
    private final int number;
    private final String customer;
    private final String subject;
    private final String skill;
    private final long createdAt;
    private final Clock clock;
    private Priority priority;
    private TicketStatus status = TicketStatus.OPEN;
    private Agent assignee;
    private long firstRespondedAt = -1;
    private final List<Comment> comments = new ArrayList<>();
    private final List<AuditEntry> audit = new ArrayList<>();

    Ticket(int number, String customer, String subject, String skill, Priority priority, Clock clock) {
        this.number = number;
        this.customer = customer;
        this.subject = subject;
        this.skill = skill;
        this.priority = priority;
        this.clock = clock;
        this.createdAt = clock.now();
        log(customer, "opened with priority " + priority);
    }

    int getNumber() { return number; }
    String getId() { return "T-" + number; }
    String getCustomer() { return customer; }
    String getSubject() { return subject; }
    String getSkill() { return skill; }
    long getCreatedAt() { return createdAt; }
    synchronized TicketStatus getStatus() { return status; }
    synchronized Priority getPriority() { return priority; }
    synchronized Agent getAssignee() { return assignee; }
    synchronized boolean isQueued() { return status == TicketStatus.OPEN || status == TicketStatus.REOPENED; }
    synchronized List<Comment> getComments() { return new ArrayList<>(comments); }
    synchronized List<AuditEntry> getAudit() { return new ArrayList<>(audit); }

    // Check the table, reserve capacity, then set the owner, all under this ticket's monitor.
    synchronized AssignOutcome assignTo(Agent agent, String actor) {
        if (!TicketStateMachine.canTransition(status, TicketStatus.ASSIGNED)) return AssignOutcome.NOT_ASSIGNABLE;
        if (!agent.tryReserve()) return AssignOutcome.AGENT_FULL;
        assignee = agent;
        apply(TicketStatus.ASSIGNED, actor, " (" + agent.getId() + ")");
        return AssignOutcome.ASSIGNED;
    }

    // Reassignment swaps the owner and keeps the status, so it is not a table transition.
    synchronized AssignOutcome reassignTo(Agent next, String actor) {
        boolean movable = status == TicketStatus.ASSIGNED || status == TicketStatus.IN_PROGRESS;
        if (!movable || assignee == null || assignee == next) return AssignOutcome.NOT_ASSIGNABLE;
        if (!next.tryReserve()) return AssignOutcome.AGENT_FULL;
        Agent previous = assignee;
        assignee = next;
        previous.release();
        log(actor, "reassigned from " + previous.getId() + " to " + next.getId());
        return AssignOutcome.ASSIGNED;
    }

    synchronized void transition(TicketStatus to, String actor) {
        if (to == TicketStatus.ASSIGNED) {
            throw new IllegalTransitionException("ASSIGNED needs an agent, use assignTo");
        }
        if (!TicketStateMachine.canTransition(status, to)) {
            throw new IllegalTransitionException(status + " -> " + to + " is not allowed, legal next states: "
                + TicketStateMachine.allowedFrom(status));
        }
        if (to == TicketStatus.OPEN || to == TicketStatus.RESOLVED) releaseAgent();
        apply(to, actor, "");
    }

    // Returns true when this comment is the first agent reply, which satisfies the first-response SLA.
    synchronized boolean addComment(String author, String text, boolean byAgent) {
        long now = clock.now();
        comments.add(new Comment(now, author, text, byAgent));
        log(author, "commented");
        if (byAgent && firstRespondedAt < 0) {
            firstRespondedAt = now;
            return true;
        }
        return false;
    }

    synchronized boolean raisePriority(Priority target, String reason) {
        boolean finished = status == TicketStatus.RESOLVED || status == TicketStatus.CLOSED;
        if (finished || target.compareTo(priority) <= 0) return false;
        log("escalation", "priority " + priority + " -> " + target + " (" + reason + ")");
        priority = target;
        return true;
    }

    synchronized void addAuditNote(String actor, String note) { log(actor, note); }

    // Re-checked by the observer because an SLA event can be stale by the time it is delivered.
    synchronized boolean isSlaOpen(SlaEventType type) {
        boolean finished = status == TicketStatus.RESOLVED || status == TicketStatus.CLOSED;
        return !finished && (!type.isFirstResponse() || firstRespondedAt < 0);
    }

    private void releaseAgent() {
        if (assignee != null) {
            assignee.release();
            assignee = null;
        }
    }

    private void apply(TicketStatus to, String actor, String detail) {
        log(actor, status + " -> " + to + detail);
        status = to;
    }

    private void log(String actor, String action) { audit.add(new AuditEntry(clock.now(), actor, action)); }
}

// ─── Assignment strategies ────────────────────────────────────────────────────
// A strategy only suggests an agent from a snapshot. The authoritative capacity check is Agent.tryReserve().
interface AssignmentStrategy {
    Agent pick(Ticket ticket, List<Agent> candidates);
}

class RoundRobinStrategy implements AssignmentStrategy {
    private int cursor = 0;

    public synchronized Agent pick(Ticket ticket, List<Agent> candidates) {
        int n = candidates.size();
        for (int i = 0; i < n; i++) {
            int index = (cursor + i) % n;
            Agent agent = candidates.get(index);
            if (agent.hasCapacity()) {
                cursor = index + 1;
                return agent;
            }
        }
        return null;
    }
}

class LeastLoadedStrategy implements AssignmentStrategy {
    public Agent pick(Ticket ticket, List<Agent> candidates) {
        Agent best = null;
        for (Agent agent : candidates) {
            if (!agent.hasCapacity()) continue;
            boolean lighter = best == null || agent.getActive() < best.getActive();
            boolean tieWithLowerId = best != null && agent.getActive() == best.getActive()
                && agent.getId().compareTo(best.getId()) < 0;
            if (lighter || tieWithLowerId) best = agent;
        }
        return best;
    }
}

// Filters to agents who have the skill, then lets an inner strategy choose among them.
class SkillBasedStrategy implements AssignmentStrategy {
    private final AssignmentStrategy inner;

    SkillBasedStrategy(AssignmentStrategy inner) { this.inner = inner; }

    public Agent pick(Ticket ticket, List<Agent> candidates) {
        List<Agent> skilled = new ArrayList<>();
        for (Agent agent : candidates) if (agent.hasSkill(ticket.getSkill())) skilled.add(agent);
        return inner.pick(ticket, skilled);
    }
}

class Dispatcher {
    private final List<Agent> agents = new CopyOnWriteArrayList<>();
    private volatile AssignmentStrategy strategy;

    Dispatcher(AssignmentStrategy strategy) { this.strategy = strategy; }

    void addAgent(Agent agent) { agents.add(agent); }
    void setStrategy(AssignmentStrategy strategy) { this.strategy = strategy; }

    Agent agent(String id) {
        for (Agent agent : agents) if (agent.getId().equals(id)) return agent;
        throw new NoSuchElementException("unknown agent " + id);
    }

    AssignOutcome assign(Ticket ticket) { return place(ticket, null); }

    AssignOutcome reassign(Ticket ticket) {
        Agent current = ticket.getAssignee();
        return current == null ? AssignOutcome.NOT_ASSIGNABLE : place(ticket, current);
    }

    // Pick, try to reserve, and when the pick lost the last slot to someone else, drop it and pick again.
    private AssignOutcome place(Ticket ticket, Agent exclude) {
        List<Agent> pool = new ArrayList<>(agents);
        if (exclude != null) pool.remove(exclude);
        AssignmentStrategy chosen = strategy;
        while (true) {
            Agent pick = chosen.pick(ticket, pool);
            if (pick == null) return AssignOutcome.NO_AGENT;
            AssignOutcome outcome = exclude == null
                ? ticket.assignTo(pick, "dispatcher")
                : ticket.reassignTo(pick, "escalation");
            if (outcome != AssignOutcome.AGENT_FULL) return outcome;
            pool.remove(pick);
        }
    }
}

// ─── SLA tracking and escalation ──────────────────────────────────────────────
class SlaEvent {
    final long at;
    final long seq;
    final Ticket ticket;
    final SlaEventType type;
    boolean cancelled;   // lazy deletion, only touched while holding the SlaTracker monitor

    SlaEvent(long at, long seq, Ticket ticket, SlaEventType type) {
        this.at = at;
        this.seq = seq;
        this.ticket = ticket;
        this.type = type;
    }
}

interface SlaListener {
    void onSlaEvent(Ticket ticket, SlaEventType type, long now);
}

// One min-heap of future deadlines. tick() only ever looks at the head, so a check costs
// O(k log n) for k events that are due, never O(n) over every open ticket.
class SlaTracker {
    private final Clock clock;
    private final SlaPolicy policy;
    private final PriorityQueue<SlaEvent> heap = new PriorityQueue<>(
        Comparator.<SlaEvent>comparingLong(e -> e.at).thenComparingLong(e -> e.seq));
    private final Map<String, List<SlaEvent>> byTicket = new HashMap<>();
    private final List<SlaListener> listeners = new CopyOnWriteArrayList<>();
    private long nextSeq = 0;

    SlaTracker(Clock clock, SlaPolicy policy) {
        this.clock = clock;
        this.policy = policy;
    }

    void addListener(SlaListener listener) { listeners.add(listener); }

    // The priority is passed in, so the tracker never takes a Ticket monitor while holding its own.
    synchronized void armFirstResponse(Ticket ticket, Priority priority, long from) {
        arm(ticket, from, policy.firstResponseWindow(priority),
            SlaEventType.FIRST_RESPONSE_AT_RISK, SlaEventType.FIRST_RESPONSE_BREACHED);
    }

    synchronized void armResolution(Ticket ticket, Priority priority, long from) {
        arm(ticket, from, policy.resolutionWindow(priority),
            SlaEventType.RESOLUTION_AT_RISK, SlaEventType.RESOLUTION_BREACHED);
    }

    synchronized void cancelFirstResponse(String ticketId) {
        List<SlaEvent> events = byTicket.get(ticketId);
        if (events == null) return;
        for (SlaEvent e : events) if (e.type.isFirstResponse()) e.cancelled = true;
        events.removeIf(e -> e.cancelled);
        if (events.isEmpty()) byTicket.remove(ticketId);
    }

    synchronized void cancelAll(String ticketId) {
        List<SlaEvent> events = byTicket.remove(ticketId);
        if (events != null) for (SlaEvent e : events) e.cancelled = true;
    }

    int tick() {
        long now = clock.now();
        List<SlaEvent> due = new ArrayList<>();
        synchronized (this) {
            while (!heap.isEmpty() && heap.peek().at <= now) {
                SlaEvent e = heap.poll();   // popping is the claim, so two tick() calls never share an event
                List<SlaEvent> events = byTicket.get(e.ticket.getId());
                if (events != null) {
                    events.remove(e);
                    if (events.isEmpty()) byTicket.remove(e.ticket.getId());
                }
                if (!e.cancelled) due.add(e);
            }
        }
        // Listeners run outside the lock because they take Ticket and Agent monitors.
        for (SlaEvent e : due) for (SlaListener l : listeners) l.onSlaEvent(e.ticket, e.type, now);
        return due.size();
    }

    private void arm(Ticket ticket, long from, long window, SlaEventType atRisk, SlaEventType breached) {
        push(new SlaEvent(from + policy.atRiskOffset(window), nextSeq++, ticket, atRisk));
        push(new SlaEvent(from + window, nextSeq++, ticket, breached));
    }

    private void push(SlaEvent event) {
        heap.add(event);
        byTicket.computeIfAbsent(event.ticket.getId(), k -> new ArrayList<>()).add(event);
    }
}

// At risk: bump one level. First response breached: hand the ticket to someone else, or go URGENT.
// Resolution breached: go URGENT. Deadlines stay as promised, so escalation never rewrites them.
class EscalationObserver implements SlaListener {
    private final Dispatcher dispatcher;

    EscalationObserver(Dispatcher dispatcher) { this.dispatcher = dispatcher; }

    public void onSlaEvent(Ticket ticket, SlaEventType type, long now) {
        if (!ticket.isSlaOpen(type)) return;
        switch (type) {
            case FIRST_RESPONSE_AT_RISK, RESOLUTION_AT_RISK ->
                ticket.raisePriority(ticket.getPriority().next(), "SLA at risk");
            case FIRST_RESPONSE_BREACHED -> {
                ticket.addAuditNote("sla", "first response SLA breached");
                if (dispatcher.reassign(ticket) != AssignOutcome.ASSIGNED) {
                    ticket.raisePriority(Priority.URGENT, "first response breached, no agent free");
                }
            }
            case RESOLUTION_BREACHED -> {
                ticket.addAuditNote("sla", "resolution SLA breached");
                ticket.raisePriority(Priority.URGENT, "resolution breached");
            }
        }
    }
}

// ─── Facade ───────────────────────────────────────────────────────────────────
class Helpdesk {
    private final Clock clock;
    private final SlaTracker sla;
    private final Dispatcher dispatcher;
    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
    private final AtomicInteger numbers = new AtomicInteger(1);

    Helpdesk(Clock clock, SlaPolicy policy, AssignmentStrategy strategy) {
        this.clock = clock;
        this.sla = new SlaTracker(clock, policy);
        this.dispatcher = new Dispatcher(strategy);
        this.sla.addListener(new EscalationObserver(dispatcher));
    }

    void addAgent(Agent agent) { dispatcher.addAgent(agent); }
    void setStrategy(AssignmentStrategy strategy) { dispatcher.setStrategy(strategy); }
    Ticket getTicket(String id) {
        Ticket ticket = tickets.get(id);
        if (ticket == null) throw new NoSuchElementException("unknown ticket " + id);
        return ticket;
    }

    Ticket createTicket(String customer, String subject, Priority priority, String skill) {
        Ticket ticket = new Ticket(numbers.getAndIncrement(), customer, subject, skill, priority, clock);
        tickets.put(ticket.getId(), ticket);
        long now = clock.now();
        sla.armFirstResponse(ticket, priority, now);
        sla.armResolution(ticket, priority, now);
        return ticket;
    }

    AssignOutcome assign(String ticketId) { return dispatcher.assign(getTicket(ticketId)); }

    // An agent pulls a specific ticket for themselves.
    AssignOutcome claim(String ticketId, String agentId) {
        return getTicket(ticketId).assignTo(dispatcher.agent(agentId), agentId);
    }

    void transition(String ticketId, TicketStatus to, String actor) {
        Ticket ticket = getTicket(ticketId);
        ticket.transition(to, actor);
        if (to == TicketStatus.RESOLVED) sla.cancelAll(ticketId);
        if (to == TicketStatus.REOPENED) sla.armResolution(ticket, ticket.getPriority(), clock.now());
    }

    boolean comment(String ticketId, String author, String text, boolean byAgent) {
        boolean firstResponse = getTicket(ticketId).addComment(author, text, byAgent);
        if (firstResponse) sla.cancelFirstResponse(ticketId);
        return firstResponse;
    }

    // Highest priority first, then oldest, then lowest ticket number.
    List<Ticket> queuedTickets() {
        List<Ticket> queue = new ArrayList<>();
        for (Ticket t : tickets.values()) if (t.isQueued()) queue.add(t);
        queue.sort(Comparator.comparing(Ticket::getPriority).reversed()
            .thenComparingLong(Ticket::getCreatedAt)
            .thenComparingInt(Ticket::getNumber));
        return queue;
    }

    int assignQueued() {
        int assigned = 0;
        for (Ticket t : queuedTickets()) {
            if (dispatcher.assign(t) == AssignOutcome.ASSIGNED) assigned++;
        }
        return assigned;
    }

    int checkSla() { return sla.tick(); }
}

// ─── Driver ───────────────────────────────────────────────────────────────────
public class Main {
    static String queueLine(Helpdesk desk) {
        StringBuilder line = new StringBuilder();
        for (Ticket t : desk.queuedTickets()) line.append(t.getId()).append('(').append(t.getPriority()).append(") ");
        return line.toString().trim();
    }

    static void strategyDemo() {
        System.out.println("=== 1. Assignment strategies on the same roster ===");
        Agent alice = new Agent("alice", 2, "billing", "general");
        Agent bob = new Agent("bob", 2, "network", "general");
        Agent carol = new Agent("carol", 1, "billing", "network");
        List<Agent> roster = List.of(alice, bob, carol);
        alice.tryReserve();   // alice already holds one ticket
        Ticket billing = new Ticket(0, "acme", "Card declined", "billing", Priority.NORMAL, new ManualClock());

        RoundRobinStrategy roundRobin = new RoundRobinStrategy();
        StringBuilder rotation = new StringBuilder();
        for (int i = 0; i < 4; i++) rotation.append(roundRobin.pick(billing, roster).getId()).append(' ');
        System.out.println("round robin picks  : " + rotation.toString().trim());
        System.out.println("least loaded picks : " + new LeastLoadedStrategy().pick(billing, roster).getId());
        System.out.println("skill based picks  : "
            + new SkillBasedStrategy(new LeastLoadedStrategy()).pick(billing, roster).getId());

        System.out.println();
        System.out.println("=== 2. Queue order: priority, then oldest, then ticket number ===");
        ManualClock clock = new ManualClock();
        Helpdesk desk = new Helpdesk(clock, new SlaPolicy(), new LeastLoadedStrategy());
        desk.createTicket("c1", "Slow dashboard", Priority.NORMAL, "general");
        clock.advanceMinutes(1);
        desk.createTicket("c2", "Login loop", Priority.HIGH, "general");
        desk.createTicket("c3", "Typo in invoice", Priority.LOW, "general");
        desk.createTicket("c4", "Checkout down", Priority.HIGH, "general");
        System.out.println("queue            : " + queueLine(desk));
        desk.addAgent(new Agent("dana", 2));
        System.out.println("assigned queued  : " + desk.assignQueued());
        System.out.println("still queued     : " + queueLine(desk));
    }

    static void lifecycleDemo() {
        System.out.println();
        System.out.println("=== 3. Lifecycle, state machine and SLA escalation ===");
        ManualClock clock = new ManualClock();
        Helpdesk desk = new Helpdesk(clock, new SlaPolicy(), new SkillBasedStrategy(new LeastLoadedStrategy()));
        desk.addAgent(new Agent("alice", 2, "billing", "general"));
        desk.addAgent(new Agent("bob", 2, "network", "general"));
        desk.addAgent(new Agent("carol", 1, "billing", "network"));

        Ticket refund = desk.createTicket("acme", "Refund missing", Priority.NORMAL, "billing");
        Ticket vpn = desk.createTicket("globex", "VPN keeps dropping", Priority.HIGH, "network");
        Ticket address = desk.createTicket("initech", "Change invoice address", Priority.LOW, "general");
        for (Ticket t : List.of(refund, vpn, address)) {
            AssignOutcome outcome = desk.assign(t.getId());
            System.out.println(t.getId() + " " + outcome + " to " + t.getAssignee().getId());
        }

        try {
            desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice");
        } catch (IllegalTransitionException e) {
            System.out.println("rejected: " + e.getMessage());
        }
        desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
        clock.advanceMinutes(10);
        System.out.println("t+10m SLA events fired: " + desk.checkSla());
        boolean first = desk.comment(refund.getId(), "alice", "Looking into the refund", true);
        System.out.println("alice replied on " + refund.getId() + ", first response recorded: " + first);

        clock.advanceMinutes(14);
        System.out.println("t+24m SLA events fired: " + desk.checkSla() + ", " + vpn.getId()
            + " is now " + vpn.getPriority());
        clock.advanceMinutes(6);
        System.out.println("t+30m SLA events fired: " + desk.checkSla() + ", " + vpn.getId()
            + " now owned by " + vpn.getAssignee().getId());
        desk.transition(vpn.getId(), TicketStatus.IN_PROGRESS, "carol");
        desk.comment(vpn.getId(), "carol", "Replaced the gateway config", true);

        desk.transition(refund.getId(), TicketStatus.WAITING_ON_CUSTOMER, "alice");
        clock.advanceMinutes(20);
        desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
        desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice");
        clock.advanceMinutes(10);
        desk.transition(refund.getId(), TicketStatus.REOPENED, "acme");
        System.out.println("t+60m reopened, queue: " + queueLine(desk) + ", assigned: " + desk.assignQueued()
            + ", owner: " + refund.getAssignee().getId());
        desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
        desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice");
        desk.transition(refund.getId(), TicketStatus.CLOSED, "alice");
        try {
            desk.transition(refund.getId(), TicketStatus.REOPENED, "acme");
        } catch (IllegalTransitionException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        clock.advanceMinutes(140);
        System.out.println("t+200m SLA events fired: " + desk.checkSla());
        clock.advanceMinutes(50);
        System.out.println("t+250m SLA events fired: " + desk.checkSla());

        for (Ticket t : List.of(refund, vpn, address)) {
            String owner = t.getAssignee() == null ? "nobody" : t.getAssignee().getId();
            System.out.println(t.getId() + " " + t.getStatus() + " " + t.getPriority() + " owner=" + owner
                + " comments=" + t.getComments().size());
        }
        System.out.println("Audit trail for " + vpn.getId() + ":");
        for (AuditEntry entry : vpn.getAudit()) System.out.println("  " + entry.format());
    }

    static void raceDemo() throws Exception {
        System.out.println();
        System.out.println("=== 4. Concurrency: claims and capacity under contention ===");
        Helpdesk desk = new Helpdesk(new ManualClock(), new SlaPolicy(), new LeastLoadedStrategy());
        Agent a1 = new Agent("a1", 2);
        Agent a2 = new Agent("a2", 2);
        Agent a3 = new Agent("a3", 1);
        for (Agent a : List.of(a1, a2, a3)) desk.addAgent(a);
        ExecutorService pool = Executors.newFixedThreadPool(12);

        Ticket contested = desk.createTicket("zeta", "Contested ticket", Priority.NORMAL, "general");
        CountDownLatch claimGate = new CountDownLatch(1);
        List<Future<AssignOutcome>> claims = new ArrayList<>();
        for (String agentId : List.of("a1", "a2")) {
            claims.add(pool.submit(() -> {
                claimGate.await();
                return desk.claim(contested.getId(), agentId);
            }));
        }
        claimGate.countDown();
        int winners = 0;
        for (Future<AssignOutcome> f : claims) if (f.get() == AssignOutcome.ASSIGNED) winners++;
        System.out.println("two agents claim " + contested.getId() + ": winners=" + winners
            + ", slots held=" + (a1.getActive() + a2.getActive()));

        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 12; i++) ids.add(desk.createTicket("c" + i, "Issue " + i, Priority.NORMAL, "general").getId());
        CountDownLatch assignGate = new CountDownLatch(1);
        List<Future<AssignOutcome>> results = new ArrayList<>();
        for (String id : ids) {
            results.add(pool.submit(() -> {
                assignGate.await();
                return desk.assign(id);
            }));
        }
        assignGate.countDown();
        int assigned = 0;
        for (Future<AssignOutcome> f : results) if (f.get() == AssignOutcome.ASSIGNED) assigned++;
        pool.shutdown();
        System.out.println("12 assigners, 4 slots left: assigned=" + assigned + ", turned away=" + (12 - assigned));
        System.out.println("a1=" + a1.getActive() + "/" + a1.getCapacity() + " a2=" + a2.getActive() + "/"
            + a2.getCapacity() + " a3=" + a3.getActive() + "/" + a3.getCapacity());
    }

    public static void main(String[] args) throws Exception {
        strategyDemo();
        lifecycleDemo();
        raceDemo();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
// Single-threaded event loop: every method below runs to completion, so a check followed by an
// update inside one method cannot interleave with another caller. No locks are needed here.

enum Priority { LOW, NORMAL, HIGH, URGENT }

function nextPriority(p: Priority): Priority {
  return p === Priority.URGENT ? p : p + 1;
}

enum TicketStatus {
  OPEN = "OPEN",
  ASSIGNED = "ASSIGNED",
  IN_PROGRESS = "IN_PROGRESS",
  WAITING_ON_CUSTOMER = "WAITING_ON_CUSTOMER",
  RESOLVED = "RESOLVED",
  CLOSED = "CLOSED",
  REOPENED = "REOPENED",
}

enum AssignOutcome {
  ASSIGNED = "ASSIGNED",
  AGENT_FULL = "AGENT_FULL",
  NOT_ASSIGNABLE = "NOT_ASSIGNABLE",
  NO_AGENT = "NO_AGENT",
}

enum SlaEventType {
  FIRST_RESPONSE_AT_RISK = "FIRST_RESPONSE_AT_RISK",
  FIRST_RESPONSE_BREACHED = "FIRST_RESPONSE_BREACHED",
  RESOLUTION_AT_RISK = "RESOLUTION_AT_RISK",
  RESOLUTION_BREACHED = "RESOLUTION_BREACHED",
}

function isFirstResponse(type: SlaEventType): boolean {
  return type === SlaEventType.FIRST_RESPONSE_AT_RISK || type === SlaEventType.FIRST_RESPONSE_BREACHED;
}

class IllegalTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IllegalTransitionError";
  }
}

// The clock is injected everywhere, so tests and demos never sleep.
interface Clock {
  now(): number;
}

class ManualClock implements Clock {
  private millis = 0;
  now(): number { return this.millis; }
  advanceMinutes(minutes: number): void { this.millis += minutes * SlaPolicy.MINUTE; }
}

// The legal-transition table. Anything not listed here is rejected.
class TicketStateMachine {
  private static readonly ALLOWED: ReadonlyMap<TicketStatus, ReadonlySet<TicketStatus>> = new Map([
    [TicketStatus.OPEN, new Set([TicketStatus.ASSIGNED])],
    [TicketStatus.ASSIGNED, new Set([TicketStatus.IN_PROGRESS, TicketStatus.OPEN])],
    [TicketStatus.IN_PROGRESS, new Set([TicketStatus.WAITING_ON_CUSTOMER, TicketStatus.RESOLVED, TicketStatus.OPEN])],
    [TicketStatus.WAITING_ON_CUSTOMER, new Set([TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED])],
    [TicketStatus.RESOLVED, new Set([TicketStatus.CLOSED, TicketStatus.REOPENED])],
    [TicketStatus.CLOSED, new Set<TicketStatus>()],
    [TicketStatus.REOPENED, new Set([TicketStatus.ASSIGNED])],
  ]);

  static canTransition(from: TicketStatus, to: TicketStatus): boolean {
    return TicketStateMachine.ALLOWED.get(from)?.has(to) ?? false;
  }

  static allowedFrom(from: TicketStatus): TicketStatus[] {
    const targets = TicketStateMachine.ALLOWED.get(from) ?? new Set<TicketStatus>();
    return Object.values(TicketStatus).filter((s) => targets.has(s));
  }
}

class SlaPolicy {
  static readonly MINUTE = 60_000;
  private readonly windows = new Map<Priority, readonly [number, number]>([
    [Priority.URGENT, [10 * SlaPolicy.MINUTE, 60 * SlaPolicy.MINUTE]],
    [Priority.HIGH, [30 * SlaPolicy.MINUTE, 240 * SlaPolicy.MINUTE]],
    [Priority.NORMAL, [120 * SlaPolicy.MINUTE, 1440 * SlaPolicy.MINUTE]],
    [Priority.LOW, [480 * SlaPolicy.MINUTE, 4320 * SlaPolicy.MINUTE]],
  ]);

  firstResponseWindow(p: Priority): number { return this.windows.get(p)![0]; }
  resolutionWindow(p: Priority): number { return this.windows.get(p)![1]; }
  // A deadline is "at risk" once 80 percent of its window has elapsed.
  atRiskOffset(window: number): number { return Math.floor((window * 4) / 5); }
}

class Agent {
  private readonly skills: Set<string>;
  private active = 0;

  constructor(private readonly id: string, private readonly capacity: number, ...skills: string[]) {
    this.skills = new Set(skills);
  }

  getId(): string { return this.id; }
  getCapacity(): number { return this.capacity; }
  getActive(): number { return this.active; }
  hasSkill(skill: string): boolean { return this.skills.has(skill); }
  hasCapacity(): boolean { return this.active < this.capacity; }

  // Check and increment in one synchronous step, so two assigners can never take the last slot.
  tryReserve(): boolean {
    if (this.active >= this.capacity) return false;
    this.active++;
    return true;
  }

  release(): void { if (this.active > 0) this.active--; }
}

class Comment {
  constructor(readonly at: number, readonly author: string, readonly text: string, readonly byAgent: boolean) {}
}

class AuditEntry {
  constructor(readonly at: number, readonly actor: string, readonly action: string) {}
  format(): string { return "t+" + Math.floor(this.at / SlaPolicy.MINUTE) + "m " + this.actor + ": " + this.action; }
}

class Ticket {
  private readonly createdAt: number;
  private status = TicketStatus.OPEN;
  private assignee: Agent | null = null;
  private firstRespondedAt = -1;
  private readonly comments: Comment[] = [];
  private readonly audit: AuditEntry[] = [];

  constructor(
    private readonly number: number,
    private readonly customer: string,
    private readonly subject: string,
    private readonly skill: string,
    private priority: Priority,
    private readonly clock: Clock,
  ) {
    this.createdAt = clock.now();
    this.log(customer, "opened with priority " + Priority[priority]);
  }

  getNumber(): number { return this.number; }
  getId(): string { return "T-" + this.number; }
  getCustomer(): string { return this.customer; }
  getSubject(): string { return this.subject; }
  getSkill(): string { return this.skill; }
  getCreatedAt(): number { return this.createdAt; }
  getStatus(): TicketStatus { return this.status; }
  getPriority(): Priority { return this.priority; }
  getAssignee(): Agent | null { return this.assignee; }
  isQueued(): boolean { return this.status === TicketStatus.OPEN || this.status === TicketStatus.REOPENED; }
  getComments(): Comment[] { return [...this.comments]; }
  getAudit(): AuditEntry[] { return [...this.audit]; }

  // Check the table, reserve capacity, then set the owner, all in one synchronous step.
  assignTo(agent: Agent, actor: string): AssignOutcome {
    if (!TicketStateMachine.canTransition(this.status, TicketStatus.ASSIGNED)) return AssignOutcome.NOT_ASSIGNABLE;
    if (!agent.tryReserve()) return AssignOutcome.AGENT_FULL;
    this.assignee = agent;
    this.apply(TicketStatus.ASSIGNED, actor, " (" + agent.getId() + ")");
    return AssignOutcome.ASSIGNED;
  }

  // Reassignment swaps the owner and keeps the status, so it is not a table transition.
  reassignTo(next: Agent, actor: string): AssignOutcome {
    const movable = this.status === TicketStatus.ASSIGNED || this.status === TicketStatus.IN_PROGRESS;
    if (!movable || this.assignee === null || this.assignee === next) return AssignOutcome.NOT_ASSIGNABLE;
    if (!next.tryReserve()) return AssignOutcome.AGENT_FULL;
    const previous = this.assignee;
    this.assignee = next;
    previous.release();
    this.log(actor, "reassigned from " + previous.getId() + " to " + next.getId());
    return AssignOutcome.ASSIGNED;
  }

  transition(to: TicketStatus, actor: string): void {
    if (to === TicketStatus.ASSIGNED) {
      throw new IllegalTransitionError("ASSIGNED needs an agent, use assignTo");
    }
    if (!TicketStateMachine.canTransition(this.status, to)) {
      throw new IllegalTransitionError(
        this.status + " -> " + to + " is not allowed, legal next states: [" +
          TicketStateMachine.allowedFrom(this.status).join(", ") + "]",
      );
    }
    if (to === TicketStatus.OPEN || to === TicketStatus.RESOLVED) this.releaseAgent();
    this.apply(to, actor, "");
  }

  // Returns true when this comment is the first agent reply, which satisfies the first-response SLA.
  addComment(author: string, text: string, byAgent: boolean): boolean {
    const now = this.clock.now();
    this.comments.push(new Comment(now, author, text, byAgent));
    this.log(author, "commented");
    if (byAgent && this.firstRespondedAt < 0) {
      this.firstRespondedAt = now;
      return true;
    }
    return false;
  }

  raisePriority(target: Priority, reason: string): boolean {
    const finished = this.status === TicketStatus.RESOLVED || this.status === TicketStatus.CLOSED;
    if (finished || target <= this.priority) return false;
    this.log("escalation", "priority " + Priority[this.priority] + " -> " + Priority[target] + " (" + reason + ")");
    this.priority = target;
    return true;
  }

  addAuditNote(actor: string, note: string): void { this.log(actor, note); }

  // Re-checked by the observer because an SLA event can be stale by the time it is delivered.
  isSlaOpen(type: SlaEventType): boolean {
    const finished = this.status === TicketStatus.RESOLVED || this.status === TicketStatus.CLOSED;
    return !finished && (!isFirstResponse(type) || this.firstRespondedAt < 0);
  }

  private releaseAgent(): void {
    if (this.assignee !== null) {
      this.assignee.release();
      this.assignee = null;
    }
  }

  private apply(to: TicketStatus, actor: string, detail: string): void {
    this.log(actor, this.status + " -> " + to + detail);
    this.status = to;
  }

  private log(actor: string, action: string): void {
    this.audit.push(new AuditEntry(this.clock.now(), actor, action));
  }
}

// ─── Assignment strategies ────────────────────────────────────────────────────
// A strategy only suggests an agent from a snapshot. The authoritative capacity check is Agent.tryReserve().
interface AssignmentStrategy {
  pick(ticket: Ticket, candidates: Agent[]): Agent | null;
}

class RoundRobinStrategy implements AssignmentStrategy {
  private cursor = 0;

  pick(_ticket: Ticket, candidates: Agent[]): Agent | null {
    const n = candidates.length;
    for (let i = 0; i < n; i++) {
      const index = (this.cursor + i) % n;
      const agent = candidates[index];
      if (agent.hasCapacity()) {
        this.cursor = index + 1;
        return agent;
      }
    }
    return null;
  }
}

class LeastLoadedStrategy implements AssignmentStrategy {
  pick(_ticket: Ticket, candidates: Agent[]): Agent | null {
    let best: Agent | null = null;
    for (const agent of candidates) {
      if (!agent.hasCapacity()) continue;
      const lighter = best === null || agent.getActive() < best.getActive();
      const tieWithLowerId = best !== null && agent.getActive() === best.getActive() && agent.getId() < best.getId();
      if (lighter || tieWithLowerId) best = agent;
    }
    return best;
  }
}

// Filters to agents who have the skill, then lets an inner strategy choose among them.
class SkillBasedStrategy implements AssignmentStrategy {
  constructor(private readonly inner: AssignmentStrategy) {}

  pick(ticket: Ticket, candidates: Agent[]): Agent | null {
    const skilled = candidates.filter((agent) => agent.hasSkill(ticket.getSkill()));
    return this.inner.pick(ticket, skilled);
  }
}

class Dispatcher {
  private readonly agents: Agent[] = [];

  constructor(private strategy: AssignmentStrategy) {}

  addAgent(agent: Agent): void { this.agents.push(agent); }
  setStrategy(strategy: AssignmentStrategy): void { this.strategy = strategy; }

  agent(id: string): Agent {
    const found = this.agents.find((a) => a.getId() === id);
    if (found === undefined) throw new Error("unknown agent " + id);
    return found;
  }

  assign(ticket: Ticket): AssignOutcome { return this.place(ticket, null); }

  reassign(ticket: Ticket): AssignOutcome {
    const current = ticket.getAssignee();
    return current === null ? AssignOutcome.NOT_ASSIGNABLE : this.place(ticket, current);
  }

  // Pick, try to reserve, and when the pick lost the last slot to someone else, drop it and pick again.
  private place(ticket: Ticket, exclude: Agent | null): AssignOutcome {
    const pool = this.agents.filter((a) => a !== exclude);
    for (;;) {
      const pick = this.strategy.pick(ticket, pool);
      if (pick === null) return AssignOutcome.NO_AGENT;
      const outcome = exclude === null ? ticket.assignTo(pick, "dispatcher") : ticket.reassignTo(pick, "escalation");
      if (outcome !== AssignOutcome.AGENT_FULL) return outcome;
      pool.splice(pool.indexOf(pick), 1);
    }
  }
}

// ─── SLA tracking and escalation ──────────────────────────────────────────────
class SlaEvent {
  cancelled = false;   // lazy deletion: the event stays in the heap and is skipped when it reaches the head

  constructor(
    readonly at: number,
    readonly seq: number,
    readonly ticket: Ticket,
    readonly type: SlaEventType,
  ) {}
}

interface SlaListener {
  onSlaEvent(ticket: Ticket, type: SlaEventType, now: number): void;
}

// A small binary min-heap, because the standard library has no priority queue.
class MinHeap<T> {
  private readonly items: T[] = [];

  constructor(private readonly before: (a: T, b: T) => boolean) {}

  peek(): T | undefined { return this.items[0]; }

  push(item: T): void {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(this.items[i], this.items[parent])) break;
      [this.items[i], this.items[parent]] = [this.items[parent], this.items[i]];
      i = parent;
    }
  }

  pop(): T | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (last !== undefined && this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.items.length && this.before(this.items[left], this.items[smallest])) smallest = left;
        if (right < this.items.length && this.before(this.items[right], this.items[smallest])) smallest = right;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

// One min-heap of future deadlines. tick() only ever looks at the head, so a check costs
// O(k log n) for k events that are due, never O(n) over every open ticket.
class SlaTracker {
  private readonly heap = new MinHeap<SlaEvent>((a, b) => a.at < b.at || (a.at === b.at && a.seq < b.seq));
  private readonly byTicket = new Map<string, SlaEvent[]>();
  private readonly listeners: SlaListener[] = [];
  private nextSeq = 0;

  constructor(private readonly clock: Clock, private readonly policy: SlaPolicy) {}

  addListener(listener: SlaListener): void { this.listeners.push(listener); }

  armFirstResponse(ticket: Ticket, priority: Priority, from: number): void {
    this.arm(ticket, from, this.policy.firstResponseWindow(priority),
      SlaEventType.FIRST_RESPONSE_AT_RISK, SlaEventType.FIRST_RESPONSE_BREACHED);
  }

  armResolution(ticket: Ticket, priority: Priority, from: number): void {
    this.arm(ticket, from, this.policy.resolutionWindow(priority),
      SlaEventType.RESOLUTION_AT_RISK, SlaEventType.RESOLUTION_BREACHED);
  }

  cancelFirstResponse(ticketId: string): void {
    const events = this.byTicket.get(ticketId);
    if (events === undefined) return;
    for (const e of events) if (isFirstResponse(e.type)) e.cancelled = true;
    const live = events.filter((e) => !e.cancelled);
    if (live.length === 0) this.byTicket.delete(ticketId);
    else this.byTicket.set(ticketId, live);
  }

  cancelAll(ticketId: string): void {
    const events = this.byTicket.get(ticketId);
    this.byTicket.delete(ticketId);
    if (events !== undefined) for (const e of events) e.cancelled = true;
  }

  tick(): number {
    const now = this.clock.now();
    const due: SlaEvent[] = [];
    for (let head = this.heap.peek(); head !== undefined && head.at <= now; head = this.heap.peek()) {
      const e = this.heap.pop()!;
      const id = e.ticket.getId();
      const events = this.byTicket.get(id)?.filter((x) => x !== e);
      if (events === undefined || events.length === 0) this.byTicket.delete(id);
      else this.byTicket.set(id, events);
      if (!e.cancelled) due.push(e);
    }
    for (const e of due) for (const l of this.listeners) l.onSlaEvent(e.ticket, e.type, now);
    return due.length;
  }

  private arm(ticket: Ticket, from: number, window: number, atRisk: SlaEventType, breached: SlaEventType): void {
    this.push(new SlaEvent(from + this.policy.atRiskOffset(window), this.nextSeq++, ticket, atRisk));
    this.push(new SlaEvent(from + window, this.nextSeq++, ticket, breached));
  }

  private push(event: SlaEvent): void {
    this.heap.push(event);
    const id = event.ticket.getId();
    const events = this.byTicket.get(id);
    if (events === undefined) this.byTicket.set(id, [event]);
    else events.push(event);
  }
}

// At risk: bump one level. First response breached: hand the ticket to someone else, or go URGENT.
// Resolution breached: go URGENT. Deadlines stay as promised, so escalation never rewrites them.
class EscalationObserver implements SlaListener {
  constructor(private readonly dispatcher: Dispatcher) {}

  onSlaEvent(ticket: Ticket, type: SlaEventType, _now: number): void {
    if (!ticket.isSlaOpen(type)) return;
    switch (type) {
      case SlaEventType.FIRST_RESPONSE_AT_RISK:
      case SlaEventType.RESOLUTION_AT_RISK:
        ticket.raisePriority(nextPriority(ticket.getPriority()), "SLA at risk");
        break;
      case SlaEventType.FIRST_RESPONSE_BREACHED:
        ticket.addAuditNote("sla", "first response SLA breached");
        if (this.dispatcher.reassign(ticket) !== AssignOutcome.ASSIGNED) {
          ticket.raisePriority(Priority.URGENT, "first response breached, no agent free");
        }
        break;
      case SlaEventType.RESOLUTION_BREACHED:
        ticket.addAuditNote("sla", "resolution SLA breached");
        ticket.raisePriority(Priority.URGENT, "resolution breached");
        break;
    }
  }
}

// ─── Facade ───────────────────────────────────────────────────────────────────
class Helpdesk {
  private readonly sla: SlaTracker;
  private readonly dispatcher: Dispatcher;
  private readonly tickets = new Map<string, Ticket>();
  private numbers = 1;

  constructor(private readonly clock: Clock, policy: SlaPolicy, strategy: AssignmentStrategy) {
    this.sla = new SlaTracker(clock, policy);
    this.dispatcher = new Dispatcher(strategy);
    this.sla.addListener(new EscalationObserver(this.dispatcher));
  }

  addAgent(agent: Agent): void { this.dispatcher.addAgent(agent); }
  setStrategy(strategy: AssignmentStrategy): void { this.dispatcher.setStrategy(strategy); }

  getTicket(id: string): Ticket {
    const ticket = this.tickets.get(id);
    if (ticket === undefined) throw new Error("unknown ticket " + id);
    return ticket;
  }

  createTicket(customer: string, subject: string, priority: Priority, skill: string): Ticket {
    const ticket = new Ticket(this.numbers++, customer, subject, skill, priority, this.clock);
    this.tickets.set(ticket.getId(), ticket);
    const now = this.clock.now();
    this.sla.armFirstResponse(ticket, priority, now);
    this.sla.armResolution(ticket, priority, now);
    return ticket;
  }

  assign(ticketId: string): AssignOutcome { return this.dispatcher.assign(this.getTicket(ticketId)); }

  // An agent pulls a specific ticket for themselves.
  claim(ticketId: string, agentId: string): AssignOutcome {
    return this.getTicket(ticketId).assignTo(this.dispatcher.agent(agentId), agentId);
  }

  transition(ticketId: string, to: TicketStatus, actor: string): void {
    const ticket = this.getTicket(ticketId);
    ticket.transition(to, actor);
    if (to === TicketStatus.RESOLVED) this.sla.cancelAll(ticketId);
    if (to === TicketStatus.REOPENED) this.sla.armResolution(ticket, ticket.getPriority(), this.clock.now());
  }

  comment(ticketId: string, author: string, text: string, byAgent: boolean): boolean {
    const firstResponse = this.getTicket(ticketId).addComment(author, text, byAgent);
    if (firstResponse) this.sla.cancelFirstResponse(ticketId);
    return firstResponse;
  }

  // Highest priority first, then oldest, then lowest ticket number.
  queuedTickets(): Ticket[] {
    return [...this.tickets.values()]
      .filter((t) => t.isQueued())
      .sort((a, b) => b.getPriority() - a.getPriority() || a.getCreatedAt() - b.getCreatedAt() || a.getNumber() - b.getNumber());
  }

  assignQueued(): number {
    let assigned = 0;
    for (const t of this.queuedTickets()) {
      if (this.dispatcher.assign(t) === AssignOutcome.ASSIGNED) assigned++;
    }
    return assigned;
  }

  checkSla(): number { return this.sla.tick(); }
}

// ─── Driver ───────────────────────────────────────────────────────────────────
function queueLine(desk: Helpdesk): string {
  return desk.queuedTickets().map((t) => t.getId() + "(" + Priority[t.getPriority()] + ")").join(" ");
}

function strategyDemo(): void {
  console.log("=== 1. Assignment strategies on the same roster ===");
  const alice = new Agent("alice", 2, "billing", "general");
  const bob = new Agent("bob", 2, "network", "general");
  const carol = new Agent("carol", 1, "billing", "network");
  const roster = [alice, bob, carol];
  alice.tryReserve();   // alice already holds one ticket
  const billing = new Ticket(0, "acme", "Card declined", "billing", Priority.NORMAL, new ManualClock());

  const roundRobin = new RoundRobinStrategy();
  const rotation: string[] = [];
  for (let i = 0; i < 4; i++) rotation.push(roundRobin.pick(billing, roster)!.getId());
  console.log("round robin picks  : " + rotation.join(" "));
  console.log("least loaded picks : " + new LeastLoadedStrategy().pick(billing, roster)!.getId());
  console.log("skill based picks  : " + new SkillBasedStrategy(new LeastLoadedStrategy()).pick(billing, roster)!.getId());

  console.log("");
  console.log("=== 2. Queue order: priority, then oldest, then ticket number ===");
  const clock = new ManualClock();
  const desk = new Helpdesk(clock, new SlaPolicy(), new LeastLoadedStrategy());
  desk.createTicket("c1", "Slow dashboard", Priority.NORMAL, "general");
  clock.advanceMinutes(1);
  desk.createTicket("c2", "Login loop", Priority.HIGH, "general");
  desk.createTicket("c3", "Typo in invoice", Priority.LOW, "general");
  desk.createTicket("c4", "Checkout down", Priority.HIGH, "general");
  console.log("queue            : " + queueLine(desk));
  desk.addAgent(new Agent("dana", 2));
  console.log("assigned queued  : " + desk.assignQueued());
  console.log("still queued     : " + queueLine(desk));
}

function expectRejected(action: () => void): void {
  try {
    action();
  } catch (e) {
    if (e instanceof IllegalTransitionError) console.log("rejected: " + e.message);
    else throw e;
  }
}

function lifecycleDemo(): void {
  console.log("");
  console.log("=== 3. Lifecycle, state machine and SLA escalation ===");
  const clock = new ManualClock();
  const desk = new Helpdesk(clock, new SlaPolicy(), new SkillBasedStrategy(new LeastLoadedStrategy()));
  desk.addAgent(new Agent("alice", 2, "billing", "general"));
  desk.addAgent(new Agent("bob", 2, "network", "general"));
  desk.addAgent(new Agent("carol", 1, "billing", "network"));

  const refund = desk.createTicket("acme", "Refund missing", Priority.NORMAL, "billing");
  const vpn = desk.createTicket("globex", "VPN keeps dropping", Priority.HIGH, "network");
  const address = desk.createTicket("initech", "Change invoice address", Priority.LOW, "general");
  for (const t of [refund, vpn, address]) {
    const outcome = desk.assign(t.getId());
    console.log(t.getId() + " " + outcome + " to " + t.getAssignee()!.getId());
  }

  expectRejected(() => desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice"));
  desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
  clock.advanceMinutes(10);
  console.log("t+10m SLA events fired: " + desk.checkSla());
  const first = desk.comment(refund.getId(), "alice", "Looking into the refund", true);
  console.log("alice replied on " + refund.getId() + ", first response recorded: " + first);

  clock.advanceMinutes(14);
  console.log("t+24m SLA events fired: " + desk.checkSla() + ", " + vpn.getId() + " is now " + Priority[vpn.getPriority()]);
  clock.advanceMinutes(6);
  console.log("t+30m SLA events fired: " + desk.checkSla() + ", " + vpn.getId() + " now owned by " + vpn.getAssignee()!.getId());
  desk.transition(vpn.getId(), TicketStatus.IN_PROGRESS, "carol");
  desk.comment(vpn.getId(), "carol", "Replaced the gateway config", true);

  desk.transition(refund.getId(), TicketStatus.WAITING_ON_CUSTOMER, "alice");
  clock.advanceMinutes(20);
  desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
  desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice");
  clock.advanceMinutes(10);
  desk.transition(refund.getId(), TicketStatus.REOPENED, "acme");
  const queueBefore = queueLine(desk);
  const reassigned = desk.assignQueued();
  console.log("t+60m reopened, queue: " + queueBefore + ", assigned: " + reassigned + ", owner: " + refund.getAssignee()!.getId());
  desk.transition(refund.getId(), TicketStatus.IN_PROGRESS, "alice");
  desk.transition(refund.getId(), TicketStatus.RESOLVED, "alice");
  desk.transition(refund.getId(), TicketStatus.CLOSED, "alice");
  expectRejected(() => desk.transition(refund.getId(), TicketStatus.REOPENED, "acme"));

  clock.advanceMinutes(140);
  console.log("t+200m SLA events fired: " + desk.checkSla());
  clock.advanceMinutes(50);
  console.log("t+250m SLA events fired: " + desk.checkSla());

  for (const t of [refund, vpn, address]) {
    const owner = t.getAssignee() === null ? "nobody" : t.getAssignee()!.getId();
    console.log(t.getId() + " " + t.getStatus() + " " + Priority[t.getPriority()] + " owner=" + owner +
      " comments=" + t.getComments().length);
  }
  console.log("Audit trail for " + vpn.getId() + ":");
  for (const entry of vpn.getAudit()) console.log("  " + entry.format());
}

async function raceDemo(): Promise<void> {
  console.log("");
  console.log("=== 4. Concurrency: claims and capacity under contention ===");
  const desk = new Helpdesk(new ManualClock(), new SlaPolicy(), new LeastLoadedStrategy());
  const a1 = new Agent("a1", 2);
  const a2 = new Agent("a2", 2);
  const a3 = new Agent("a3", 1);
  for (const a of [a1, a2, a3]) desk.addAgent(a);

  // Promise.all only schedules these calls. Each one still runs to completion on the event loop,
  // so the check and the update inside assignTo cannot interleave. Java and Python need real locks.
  const contested = desk.createTicket("zeta", "Contested ticket", Priority.NORMAL, "general");
  const claims = await Promise.all(["a1", "a2"].map(async (agentId) => desk.claim(contested.getId(), agentId)));
  const winners = claims.filter((o) => o === AssignOutcome.ASSIGNED).length;
  console.log("two agents claim " + contested.getId() + ": winners=" + winners + ", slots held=" + (a1.getActive() + a2.getActive()));

  const ids: string[] = [];
  for (let i = 0; i < 12; i++) ids.push(desk.createTicket("c" + i, "Issue " + i, Priority.NORMAL, "general").getId());
  const results = await Promise.all(ids.map(async (id) => desk.assign(id)));
  const assigned = results.filter((o) => o === AssignOutcome.ASSIGNED).length;
  console.log("12 assigners, 4 slots left: assigned=" + assigned + ", turned away=" + (12 - assigned));
  console.log("a1=" + a1.getActive() + "/" + a1.getCapacity() + " a2=" + a2.getActive() + "/" + a2.getCapacity() +
    " a3=" + a3.getActive() + "/" + a3.getCapacity());
}

async function runDriver(): Promise<void> {
  strategyDemo();
  lifecycleDemo();
  await raceDemo();
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import heapq
import threading
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from enum import Enum, IntEnum
from typing import Dict, List, Optional, Set


class Priority(IntEnum):
    LOW = 0
    NORMAL = 1
    HIGH = 2
    URGENT = 3

    def next(self) -> "Priority":
        return self if self is Priority.URGENT else Priority(self + 1)


class TicketStatus(Enum):
    OPEN = "OPEN"
    ASSIGNED = "ASSIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    WAITING_ON_CUSTOMER = "WAITING_ON_CUSTOMER"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"
    REOPENED = "REOPENED"


class AssignOutcome(Enum):
    ASSIGNED = "ASSIGNED"
    AGENT_FULL = "AGENT_FULL"
    NOT_ASSIGNABLE = "NOT_ASSIGNABLE"
    NO_AGENT = "NO_AGENT"


class SlaEventType(Enum):
    FIRST_RESPONSE_AT_RISK = "FIRST_RESPONSE_AT_RISK"
    FIRST_RESPONSE_BREACHED = "FIRST_RESPONSE_BREACHED"
    RESOLUTION_AT_RISK = "RESOLUTION_AT_RISK"
    RESOLUTION_BREACHED = "RESOLUTION_BREACHED"

    @property
    def is_first_response(self) -> bool:
        return self.name.startswith("FIRST_RESPONSE")


class IllegalTransitionError(Exception):
    pass


MINUTE = 60_000


# The clock is injected everywhere, so tests and demos never sleep.
class Clock(ABC):
    @abstractmethod
    def now(self) -> int: ...


class ManualClock(Clock):
    def __init__(self) -> None:
        self._millis = 0

    def now(self) -> int:
        return self._millis

    def advance_minutes(self, minutes: int) -> None:
        self._millis += minutes * MINUTE


# The legal-transition table. Anything not listed here is rejected.
class TicketStateMachine:
    _ALLOWED: Dict[TicketStatus, Set[TicketStatus]] = {
        TicketStatus.OPEN: {TicketStatus.ASSIGNED},
        TicketStatus.ASSIGNED: {TicketStatus.IN_PROGRESS, TicketStatus.OPEN},
        TicketStatus.IN_PROGRESS: {TicketStatus.WAITING_ON_CUSTOMER, TicketStatus.RESOLVED, TicketStatus.OPEN},
        TicketStatus.WAITING_ON_CUSTOMER: {TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED},
        TicketStatus.RESOLVED: {TicketStatus.CLOSED, TicketStatus.REOPENED},
        TicketStatus.CLOSED: set(),
        TicketStatus.REOPENED: {TicketStatus.ASSIGNED},
    }

    @staticmethod
    def can_transition(source: TicketStatus, target: TicketStatus) -> bool:
        return target in TicketStateMachine._ALLOWED[source]

    @staticmethod
    def allowed_from(source: TicketStatus) -> List[TicketStatus]:
        targets = TicketStateMachine._ALLOWED[source]
        return [s for s in TicketStatus if s in targets]


class SlaPolicy:
    def __init__(self) -> None:
        self._windows = {
            Priority.URGENT: (10 * MINUTE, 60 * MINUTE),
            Priority.HIGH: (30 * MINUTE, 240 * MINUTE),
            Priority.NORMAL: (120 * MINUTE, 1440 * MINUTE),
            Priority.LOW: (480 * MINUTE, 4320 * MINUTE),
        }

    def first_response_window(self, priority: Priority) -> int:
        return self._windows[priority][0]

    def resolution_window(self, priority: Priority) -> int:
        return self._windows[priority][1]

    # A deadline is "at risk" once 80 percent of its window has elapsed.
    def at_risk_offset(self, window: int) -> int:
        return window * 4 // 5


class Agent:
    def __init__(self, agent_id: str, capacity: int, *skills: str) -> None:
        self.id = agent_id
        self.capacity = capacity
        self._skills = set(skills)
        self._active = 0
        self._lock = threading.Lock()

    def has_skill(self, skill: str) -> bool:
        return skill in self._skills

    @property
    def active(self) -> int:
        with self._lock:
            return self._active

    def has_capacity(self) -> bool:
        with self._lock:
            return self._active < self.capacity

    # Check and increment under one lock, so two assigners can never take the last slot.
    def try_reserve(self) -> bool:
        with self._lock:
            if self._active >= self.capacity:
                return False
            self._active += 1
            return True

    def release(self) -> None:
        with self._lock:
            if self._active > 0:
                self._active -= 1


@dataclass(frozen=True)
class Comment:
    at: int
    author: str
    text: str
    by_agent: bool


@dataclass(frozen=True)
class AuditEntry:
    at: int
    actor: str
    action: str

    def format(self) -> str:
        return f"t+{self.at // MINUTE}m {self.actor}: {self.action}"


# Lock order everywhere: Ticket lock first, then at most one Agent lock at a time.
# Agent never calls back into Ticket, so the two locks can never be taken in opposite order.
class Ticket:
    def __init__(self, number: int, customer: str, subject: str, skill: str,
                 priority: Priority, clock: Clock) -> None:
        self.number = number
        self.customer = customer
        self.subject = subject
        self.skill = skill
        self.created_at = clock.now()
        self._clock = clock
        self._lock = threading.RLock()
        self._priority = priority
        self._status = TicketStatus.OPEN
        self._assignee: Optional[Agent] = None
        self._first_responded_at = -1
        self._comments: List[Comment] = []
        self._audit: List[AuditEntry] = []
        self._log(customer, f"opened with priority {priority.name}")

    @property
    def id(self) -> str:
        return f"T-{self.number}"

    @property
    def status(self) -> TicketStatus:
        with self._lock:
            return self._status

    @property
    def priority(self) -> Priority:
        with self._lock:
            return self._priority

    @property
    def assignee(self) -> Optional[Agent]:
        with self._lock:
            return self._assignee

    @property
    def comments(self) -> List[Comment]:
        with self._lock:
            return list(self._comments)

    @property
    def audit(self) -> List[AuditEntry]:
        with self._lock:
            return list(self._audit)

    def is_queued(self) -> bool:
        with self._lock:
            return self._status in (TicketStatus.OPEN, TicketStatus.REOPENED)

    # Check the table, reserve capacity, then set the owner, all under this ticket's lock.
    def assign_to(self, agent: Agent, actor: str) -> AssignOutcome:
        with self._lock:
            if not TicketStateMachine.can_transition(self._status, TicketStatus.ASSIGNED):
                return AssignOutcome.NOT_ASSIGNABLE
            if not agent.try_reserve():
                return AssignOutcome.AGENT_FULL
            self._assignee = agent
            self._apply(TicketStatus.ASSIGNED, actor, f" ({agent.id})")
            return AssignOutcome.ASSIGNED

    # Reassignment swaps the owner and keeps the status, so it is not a table transition.
    def reassign_to(self, nxt: Agent, actor: str) -> AssignOutcome:
        with self._lock:
            movable = self._status in (TicketStatus.ASSIGNED, TicketStatus.IN_PROGRESS)
            if not movable or self._assignee is None or self._assignee is nxt:
                return AssignOutcome.NOT_ASSIGNABLE
            if not nxt.try_reserve():
                return AssignOutcome.AGENT_FULL
            previous = self._assignee
            self._assignee = nxt
            previous.release()
            self._log(actor, f"reassigned from {previous.id} to {nxt.id}")
            return AssignOutcome.ASSIGNED

    def transition(self, to: TicketStatus, actor: str) -> None:
        with self._lock:
            if to is TicketStatus.ASSIGNED:
                raise IllegalTransitionError("ASSIGNED needs an agent, use assign_to")
            if not TicketStateMachine.can_transition(self._status, to):
                legal = ", ".join(s.name for s in TicketStateMachine.allowed_from(self._status))
                raise IllegalTransitionError(
                    f"{self._status.name} -> {to.name} is not allowed, legal next states: [{legal}]")
            if to in (TicketStatus.OPEN, TicketStatus.RESOLVED):
                self._release_agent()
            self._apply(to, actor, "")

    # Returns True when this comment is the first agent reply, which satisfies the first-response SLA.
    def add_comment(self, author: str, text: str, by_agent: bool) -> bool:
        with self._lock:
            now = self._clock.now()
            self._comments.append(Comment(now, author, text, by_agent))
            self._log(author, "commented")
            if by_agent and self._first_responded_at < 0:
                self._first_responded_at = now
                return True
            return False

    def raise_priority(self, target: Priority, reason: str) -> bool:
        with self._lock:
            finished = self._status in (TicketStatus.RESOLVED, TicketStatus.CLOSED)
            if finished or target <= self._priority:
                return False
            self._log("escalation", f"priority {self._priority.name} -> {target.name} ({reason})")
            self._priority = target
            return True

    def add_audit_note(self, actor: str, note: str) -> None:
        with self._lock:
            self._log(actor, note)

    # Re-checked by the observer because an SLA event can be stale by the time it is delivered.
    def is_sla_open(self, event_type: SlaEventType) -> bool:
        with self._lock:
            finished = self._status in (TicketStatus.RESOLVED, TicketStatus.CLOSED)
            return not finished and (not event_type.is_first_response or self._first_responded_at < 0)

    def _release_agent(self) -> None:
        if self._assignee is not None:
            self._assignee.release()
            self._assignee = None

    def _apply(self, to: TicketStatus, actor: str, detail: str) -> None:
        self._log(actor, f"{self._status.name} -> {to.name}{detail}")
        self._status = to

    def _log(self, actor: str, action: str) -> None:
        self._audit.append(AuditEntry(self._clock.now(), actor, action))


# ─── Assignment strategies ────────────────────────────────────────────────────
# A strategy only suggests an agent from a snapshot. The authoritative capacity check is Agent.try_reserve().
class AssignmentStrategy(ABC):
    @abstractmethod
    def pick(self, ticket: Ticket, candidates: List[Agent]) -> Optional[Agent]: ...


class RoundRobinStrategy(AssignmentStrategy):
    def __init__(self) -> None:
        self._cursor = 0
        self._lock = threading.Lock()

    def pick(self, ticket: Ticket, candidates: List[Agent]) -> Optional[Agent]:
        with self._lock:
            n = len(candidates)
            for i in range(n):
                index = (self._cursor + i) % n
                if candidates[index].has_capacity():
                    self._cursor = index + 1
                    return candidates[index]
            return None


class LeastLoadedStrategy(AssignmentStrategy):
    def pick(self, ticket: Ticket, candidates: List[Agent]) -> Optional[Agent]:
        best: Optional[Agent] = None
        for agent in candidates:
            if not agent.has_capacity():
                continue
            lighter = best is None or agent.active < best.active
            tie_with_lower_id = best is not None and agent.active == best.active and agent.id < best.id
            if lighter or tie_with_lower_id:
                best = agent
        return best


# Filters to agents who have the skill, then lets an inner strategy choose among them.
class SkillBasedStrategy(AssignmentStrategy):
    def __init__(self, inner: AssignmentStrategy) -> None:
        self._inner = inner

    def pick(self, ticket: Ticket, candidates: List[Agent]) -> Optional[Agent]:
        skilled = [a for a in candidates if a.has_skill(ticket.skill)]
        return self._inner.pick(ticket, skilled)


class Dispatcher:
    def __init__(self, strategy: AssignmentStrategy) -> None:
        self._agents: List[Agent] = []
        self._strategy = strategy

    def add_agent(self, agent: Agent) -> None:
        self._agents.append(agent)

    def set_strategy(self, strategy: AssignmentStrategy) -> None:
        self._strategy = strategy

    def agent(self, agent_id: str) -> Agent:
        for a in self._agents:
            if a.id == agent_id:
                return a
        raise KeyError(f"unknown agent {agent_id}")

    def assign(self, ticket: Ticket) -> AssignOutcome:
        return self._place(ticket, None)

    def reassign(self, ticket: Ticket) -> AssignOutcome:
        current = ticket.assignee
        return AssignOutcome.NOT_ASSIGNABLE if current is None else self._place(ticket, current)

    # Pick, try to reserve, and when the pick lost the last slot to someone else, drop it and pick again.
    def _place(self, ticket: Ticket, exclude: Optional[Agent]) -> AssignOutcome:
        pool = [a for a in list(self._agents) if a is not exclude]
        strategy = self._strategy
        while True:
            pick = strategy.pick(ticket, pool)
            if pick is None:
                return AssignOutcome.NO_AGENT
            if exclude is None:
                outcome = ticket.assign_to(pick, "dispatcher")
            else:
                outcome = ticket.reassign_to(pick, "escalation")
            if outcome is not AssignOutcome.AGENT_FULL:
                return outcome
            pool.remove(pick)


# ─── SLA tracking and escalation ──────────────────────────────────────────────
class SlaEvent:
    def __init__(self, at: int, seq: int, ticket: Ticket, event_type: SlaEventType) -> None:
        self.at = at
        self.seq = seq
        self.ticket = ticket
        self.type = event_type
        self.cancelled = False   # lazy deletion, only touched while holding the SlaTracker lock


class SlaListener(ABC):
    @abstractmethod
    def on_sla_event(self, ticket: Ticket, event_type: SlaEventType, now: int) -> None: ...


# One min-heap of future deadlines. tick() only ever looks at the head, so a check costs
# O(k log n) for k events that are due, never O(n) over every open ticket.
class SlaTracker:
    def __init__(self, clock: Clock, policy: SlaPolicy) -> None:
        self._clock = clock
        self._policy = policy
        self._lock = threading.Lock()
        self._heap: List[tuple] = []   # (at, seq, event): seq is unique, so events are never compared
        self._by_ticket: Dict[str, List[SlaEvent]] = {}
        self._listeners: List[SlaListener] = []
        self._next_seq = 0

    def add_listener(self, listener: SlaListener) -> None:
        self._listeners.append(listener)

    # The priority is passed in, so the tracker never takes a Ticket lock while holding its own.
    def arm_first_response(self, ticket: Ticket, priority: Priority, start: int) -> None:
        with self._lock:
            self._arm(ticket, start, self._policy.first_response_window(priority),
                      SlaEventType.FIRST_RESPONSE_AT_RISK, SlaEventType.FIRST_RESPONSE_BREACHED)

    def arm_resolution(self, ticket: Ticket, priority: Priority, start: int) -> None:
        with self._lock:
            self._arm(ticket, start, self._policy.resolution_window(priority),
                      SlaEventType.RESOLUTION_AT_RISK, SlaEventType.RESOLUTION_BREACHED)

    def cancel_first_response(self, ticket_id: str) -> None:
        with self._lock:
            events = self._by_ticket.get(ticket_id)
            if events is None:
                return
            for e in events:
                if e.type.is_first_response:
                    e.cancelled = True
            live = [e for e in events if not e.cancelled]
            if live:
                self._by_ticket[ticket_id] = live
            else:
                del self._by_ticket[ticket_id]

    def cancel_all(self, ticket_id: str) -> None:
        with self._lock:
            for e in self._by_ticket.pop(ticket_id, []):
                e.cancelled = True

    def tick(self) -> int:
        now = self._clock.now()
        due: List[SlaEvent] = []
        with self._lock:
            while self._heap and self._heap[0][0] <= now:
                event = heapq.heappop(self._heap)[2]   # popping is the claim, so two tick() calls never share an event
                events = self._by_ticket.get(event.ticket.id)
                if events is not None:
                    if event in events:
                        events.remove(event)
                    if not events:
                        del self._by_ticket[event.ticket.id]
                if not event.cancelled:
                    due.append(event)
        # Listeners run outside the lock because they take Ticket and Agent locks.
        for event in due:
            for listener in self._listeners:
                listener.on_sla_event(event.ticket, event.type, now)
        return len(due)

    def _arm(self, ticket: Ticket, start: int, window: int,
             at_risk: SlaEventType, breached: SlaEventType) -> None:
        self._push(SlaEvent(start + self._policy.at_risk_offset(window), self._next_seq, ticket, at_risk))
        self._push(SlaEvent(start + window, self._next_seq + 1, ticket, breached))
        self._next_seq += 2

    def _push(self, event: SlaEvent) -> None:
        heapq.heappush(self._heap, (event.at, event.seq, event))
        self._by_ticket.setdefault(event.ticket.id, []).append(event)


# At risk: bump one level. First response breached: hand the ticket to someone else, or go URGENT.
# Resolution breached: go URGENT. Deadlines stay as promised, so escalation never rewrites them.
class EscalationObserver(SlaListener):
    def __init__(self, dispatcher: Dispatcher) -> None:
        self._dispatcher = dispatcher

    def on_sla_event(self, ticket: Ticket, event_type: SlaEventType, now: int) -> None:
        if not ticket.is_sla_open(event_type):
            return
        if event_type in (SlaEventType.FIRST_RESPONSE_AT_RISK, SlaEventType.RESOLUTION_AT_RISK):
            ticket.raise_priority(ticket.priority.next(), "SLA at risk")
        elif event_type is SlaEventType.FIRST_RESPONSE_BREACHED:
            ticket.add_audit_note("sla", "first response SLA breached")
            if self._dispatcher.reassign(ticket) is not AssignOutcome.ASSIGNED:
                ticket.raise_priority(Priority.URGENT, "first response breached, no agent free")
        else:
            ticket.add_audit_note("sla", "resolution SLA breached")
            ticket.raise_priority(Priority.URGENT, "resolution breached")


# ─── Facade ───────────────────────────────────────────────────────────────────
class Helpdesk:
    def __init__(self, clock: Clock, policy: SlaPolicy, strategy: AssignmentStrategy) -> None:
        self._clock = clock
        self._sla = SlaTracker(clock, policy)
        self._dispatcher = Dispatcher(strategy)
        self._sla.add_listener(EscalationObserver(self._dispatcher))
        self._tickets: Dict[str, Ticket] = {}
        self._lock = threading.Lock()
        self._numbers = 0

    def add_agent(self, agent: Agent) -> None:
        self._dispatcher.add_agent(agent)

    def set_strategy(self, strategy: AssignmentStrategy) -> None:
        self._dispatcher.set_strategy(strategy)

    def get_ticket(self, ticket_id: str) -> Ticket:
        with self._lock:
            ticket = self._tickets.get(ticket_id)
        if ticket is None:
            raise KeyError(f"unknown ticket {ticket_id}")
        return ticket

    def create_ticket(self, customer: str, subject: str, priority: Priority, skill: str) -> Ticket:
        with self._lock:
            self._numbers += 1
            ticket = Ticket(self._numbers, customer, subject, skill, priority, self._clock)
            self._tickets[ticket.id] = ticket
        now = self._clock.now()
        self._sla.arm_first_response(ticket, priority, now)
        self._sla.arm_resolution(ticket, priority, now)
        return ticket

    def assign(self, ticket_id: str) -> AssignOutcome:
        return self._dispatcher.assign(self.get_ticket(ticket_id))

    # An agent pulls a specific ticket for themselves.
    def claim(self, ticket_id: str, agent_id: str) -> AssignOutcome:
        return self.get_ticket(ticket_id).assign_to(self._dispatcher.agent(agent_id), agent_id)

    def transition(self, ticket_id: str, to: TicketStatus, actor: str) -> None:
        ticket = self.get_ticket(ticket_id)
        ticket.transition(to, actor)
        if to is TicketStatus.RESOLVED:
            self._sla.cancel_all(ticket_id)
        if to is TicketStatus.REOPENED:
            self._sla.arm_resolution(ticket, ticket.priority, self._clock.now())

    def comment(self, ticket_id: str, author: str, text: str, by_agent: bool) -> bool:
        first_response = self.get_ticket(ticket_id).add_comment(author, text, by_agent)
        if first_response:
            self._sla.cancel_first_response(ticket_id)
        return first_response

    # Highest priority first, then oldest, then lowest ticket number.
    def queued_tickets(self) -> List[Ticket]:
        with self._lock:
            snapshot = list(self._tickets.values())
        queue = [t for t in snapshot if t.is_queued()]
        queue.sort(key=lambda t: (-int(t.priority), t.created_at, t.number))
        return queue

    def assign_queued(self) -> int:
        assigned = 0
        for ticket in self.queued_tickets():
            if self._dispatcher.assign(ticket) is AssignOutcome.ASSIGNED:
                assigned += 1
        return assigned

    def check_sla(self) -> int:
        return self._sla.tick()


# ─── Driver ───────────────────────────────────────────────────────────────────
def queue_line(desk: Helpdesk) -> str:
    return " ".join(f"{t.id}({t.priority.name})" for t in desk.queued_tickets())


def strategy_demo() -> None:
    print("=== 1. Assignment strategies on the same roster ===")
    alice = Agent("alice", 2, "billing", "general")
    bob = Agent("bob", 2, "network", "general")
    carol = Agent("carol", 1, "billing", "network")
    roster = [alice, bob, carol]
    alice.try_reserve()   # alice already holds one ticket
    billing = Ticket(0, "acme", "Card declined", "billing", Priority.NORMAL, ManualClock())

    round_robin = RoundRobinStrategy()
    rotation = [round_robin.pick(billing, roster).id for _ in range(4)]
    print("round robin picks  : " + " ".join(rotation))
    print("least loaded picks : " + LeastLoadedStrategy().pick(billing, roster).id)
    print("skill based picks  : " + SkillBasedStrategy(LeastLoadedStrategy()).pick(billing, roster).id)

    print()
    print("=== 2. Queue order: priority, then oldest, then ticket number ===")
    clock = ManualClock()
    desk = Helpdesk(clock, SlaPolicy(), LeastLoadedStrategy())
    desk.create_ticket("c1", "Slow dashboard", Priority.NORMAL, "general")
    clock.advance_minutes(1)
    desk.create_ticket("c2", "Login loop", Priority.HIGH, "general")
    desk.create_ticket("c3", "Typo in invoice", Priority.LOW, "general")
    desk.create_ticket("c4", "Checkout down", Priority.HIGH, "general")
    print("queue            : " + queue_line(desk))
    desk.add_agent(Agent("dana", 2))
    print(f"assigned queued  : {desk.assign_queued()}")
    print("still queued     : " + queue_line(desk))


def expect_rejected(action) -> None:
    try:
        action()
    except IllegalTransitionError as error:
        print(f"rejected: {error}")


def lifecycle_demo() -> None:
    print()
    print("=== 3. Lifecycle, state machine and SLA escalation ===")
    clock = ManualClock()
    desk = Helpdesk(clock, SlaPolicy(), SkillBasedStrategy(LeastLoadedStrategy()))
    desk.add_agent(Agent("alice", 2, "billing", "general"))
    desk.add_agent(Agent("bob", 2, "network", "general"))
    desk.add_agent(Agent("carol", 1, "billing", "network"))

    refund = desk.create_ticket("acme", "Refund missing", Priority.NORMAL, "billing")
    vpn = desk.create_ticket("globex", "VPN keeps dropping", Priority.HIGH, "network")
    address = desk.create_ticket("initech", "Change invoice address", Priority.LOW, "general")
    for t in (refund, vpn, address):
        outcome = desk.assign(t.id)
        print(f"{t.id} {outcome.name} to {t.assignee.id}")

    expect_rejected(lambda: desk.transition(refund.id, TicketStatus.RESOLVED, "alice"))
    desk.transition(refund.id, TicketStatus.IN_PROGRESS, "alice")
    clock.advance_minutes(10)
    print(f"t+10m SLA events fired: {desk.check_sla()}")
    first = desk.comment(refund.id, "alice", "Looking into the refund", True)
    print(f"alice replied on {refund.id}, first response recorded: {str(first).lower()}")

    clock.advance_minutes(14)
    fired = desk.check_sla()
    print(f"t+24m SLA events fired: {fired}, {vpn.id} is now {vpn.priority.name}")
    clock.advance_minutes(6)
    fired = desk.check_sla()
    print(f"t+30m SLA events fired: {fired}, {vpn.id} now owned by {vpn.assignee.id}")
    desk.transition(vpn.id, TicketStatus.IN_PROGRESS, "carol")
    desk.comment(vpn.id, "carol", "Replaced the gateway config", True)

    desk.transition(refund.id, TicketStatus.WAITING_ON_CUSTOMER, "alice")
    clock.advance_minutes(20)
    desk.transition(refund.id, TicketStatus.IN_PROGRESS, "alice")
    desk.transition(refund.id, TicketStatus.RESOLVED, "alice")
    clock.advance_minutes(10)
    desk.transition(refund.id, TicketStatus.REOPENED, "acme")
    queue_before = queue_line(desk)
    reassigned = desk.assign_queued()
    print(f"t+60m reopened, queue: {queue_before}, assigned: {reassigned}, owner: {refund.assignee.id}")
    desk.transition(refund.id, TicketStatus.IN_PROGRESS, "alice")
    desk.transition(refund.id, TicketStatus.RESOLVED, "alice")
    desk.transition(refund.id, TicketStatus.CLOSED, "alice")
    expect_rejected(lambda: desk.transition(refund.id, TicketStatus.REOPENED, "acme"))

    clock.advance_minutes(140)
    print(f"t+200m SLA events fired: {desk.check_sla()}")
    clock.advance_minutes(50)
    print(f"t+250m SLA events fired: {desk.check_sla()}")

    for t in (refund, vpn, address):
        owner = "nobody" if t.assignee is None else t.assignee.id
        print(f"{t.id} {t.status.name} {t.priority.name} owner={owner} comments={len(t.comments)}")
    print(f"Audit trail for {vpn.id}:")
    for entry in vpn.audit:
        print("  " + entry.format())


def race_demo() -> None:
    print()
    print("=== 4. Concurrency: claims and capacity under contention ===")
    desk = Helpdesk(ManualClock(), SlaPolicy(), LeastLoadedStrategy())
    a1, a2, a3 = Agent("a1", 2), Agent("a2", 2), Agent("a3", 1)
    for a in (a1, a2, a3):
        desk.add_agent(a)

    with ThreadPoolExecutor(max_workers=12) as pool:
        contested = desk.create_ticket("zeta", "Contested ticket", Priority.NORMAL, "general")
        claim_gate = threading.Event()

        def claim(agent_id: str) -> AssignOutcome:
            claim_gate.wait()
            return desk.claim(contested.id, agent_id)

        claims = [pool.submit(claim, agent_id) for agent_id in ("a1", "a2")]
        claim_gate.set()
        winners = sum(1 for f in claims if f.result() is AssignOutcome.ASSIGNED)
        print(f"two agents claim {contested.id}: winners={winners}, slots held={a1.active + a2.active}")

        ids = [desk.create_ticket(f"c{i}", f"Issue {i}", Priority.NORMAL, "general").id for i in range(12)]
        assign_gate = threading.Event()

        def assign(ticket_id: str) -> AssignOutcome:
            assign_gate.wait()
            return desk.assign(ticket_id)

        results = [pool.submit(assign, ticket_id) for ticket_id in ids]
        assign_gate.set()
        assigned = sum(1 for f in results if f.result() is AssignOutcome.ASSIGNED)
    print(f"12 assigners, 4 slots left: assigned={assigned}, turned away={12 - assigned}")
    print(f"a1={a1.active}/{a1.capacity} a2={a2.active}/{a2.capacity} a3={a3.active}/{a3.capacity}")


if __name__ == "__main__":
    strategy_demo()
    lifecycle_demo()
    race_demo()
`;

export const content: ProblemContent = {
  slug: "109-helpdesk-ticketing",
  quickCard: {
    kind: "lld",
    entities: [
      "Helpdesk",
      "Ticket",
      "TicketStateMachine",
      "Agent",
      "AssignmentStrategy",
      "Dispatcher",
      "SlaTracker",
      "EscalationObserver",
    ],
    patterns: [
      { pattern: "Strategy", where: "`AssignmentStrategy` swaps round robin, least loaded and skill based picking, and `SkillBasedStrategy` wraps another strategy." },
      { pattern: "State", where: "`TicketStateMachine` holds the legal-transition table, so `Ticket.transition()` rejects any move not listed." },
      { pattern: "Observer", where: "`SlaTracker` notifies listeners, and `EscalationObserver` raises priority or reassigns on at-risk and breach events." },
      { pattern: "Lock ordering", where: "Ticket monitor first, then one `Agent` monitor at a time, so no wait cycle can form." },
    ],
    keyIdea: "Keep every future deadline in one min-heap so the SLA check peeks only the head instead of scanning all open tickets, and treat each lifecycle move as a lookup in a transition table. Escalation never rewrites a deadline, so heap entries are only cancelled.",
    hazard: "Two assigners can pick the same agent with one slot left, or two agents can claim one ticket. `Agent.tryReserve()` checks and increments in one monitor, and `Ticket.assignTo()` checks the table first, so the loser never takes a slot.",
    extensions: [
      "Merge duplicates: move comments to the survivor, give the loser a terminal MERGED state and cancel its pending `SlaEvent`s.",
      "Business-hours SLA clocks: add a calendar that turns a window into a due time skipping nights and holidays, and keep the heap as is.",
      "Satisfaction survey on close: add a status listener that fires on CLOSED and stores the customer rating on the ticket.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two dispatchers pick the same agent who has one free slot. Walk me through who wins and where the loser ends up.",
        answer: "The strategy only suggests from a snapshot, so both may pick the same Agent. Ticket.assignTo() then calls Agent.tryReserve(), which checks active against capacity and increments in one monitor. The winner gets ASSIGNED. The loser gets AGENT_FULL, and Dispatcher.place() removes that agent from its pool and asks the strategy again. If the pool empties it returns NO_AGENT and the ticket stays queued for assignQueued() to retry.",
        level: "senior",
      },
      {
        question: "Product wants a MERGED status for duplicate tickets. What do you touch and what could go wrong?",
        answer: "Add MERGED to TicketStatus and a row in TicketStateMachine, with no outgoing edges like CLOSED. Allow it from OPEN, ASSIGNED, IN_PROGRESS and WAITING_ON_CUSTOMER. In Helpdesk add a merge method that moves comments to the survivor, calls sla.cancelAll(loserId) and releases the agent through the same releaseAgent() path. The risk is forgetting the release, which leaks a capacity slot forever, so put the release inside Ticket.transition().",
        level: "senior",
      },
      {
        question: "How do you test that a first response breach reassigns a ticket, without waiting an hour?",
        answer: "Helpdesk takes a Clock, and the demo uses ManualClock. Create an URGENT ticket, assign it, advance the clock past firstResponseWindow, then call checkSla(). SlaTracker.tick() pops the due events and EscalationObserver calls dispatcher.reassign(). Assert the assignee changed and the old agent active count dropped. For the no agent case, fill the others and assert the priority raised to URGENT with an audit entry.",
        level: "senior",
      },
      {
        question: "A customer replies and the first response SLA should stop, but an at risk event for it is already popped by tick(). How does the design stay correct?",
        answer: "tick() collects due events inside the lock and runs listeners outside it, so an event can go stale in between. EscalationObserver calls ticket.isSlaOpen(type) first. That method re-checks under the Ticket monitor that the ticket is not RESOLVED or CLOSED and that firstRespondedAt is still unset for first response types. A stale event is dropped. The cost is that the check is duplicated knowledge of what makes a deadline still relevant.",
        level: "staff",
      },
      {
        question: "Why are SLA deadlines in one heap, and what changes with business hours or 100,000 open tickets?",
        answer: "SlaTracker keeps one PriorityQueue ordered by time then seq, so tick() only looks at the head and costs O(k log n) for k due events. With 100,000 tickets that stays cheap. Business hours only change how arm() computes at, via a calendar that converts a window into a due time, so the heap stays. The weak spot is the single SlaTracker monitor and the in memory heap, which a multi node system would replace with a shared delayed queue.",
        level: "staff",
      },
      {
        question: "Walk through the lock order in the escalation path and say how a deadlock could be introduced by a change.",
        answer: "The rule is Ticket monitor first, then one Agent monitor at a time. Agent never calls Ticket. reassignTo() takes next.tryReserve() then previous.release(), one after the other, never nested. SlaTracker never holds its lock while calling listeners, because tick() runs them after the synchronized block. A deadlock would appear if Agent called ticket.getStatus(), or if arm() read ticket.getPriority() while holding the tracker lock, which is why the priority is passed in.",
        level: "staff",
      },
      {
        question: "Why a transition table in TicketStateMachine and not a State class per status?",
        answer: "Statuses here differ in which moves are legal, not in behavior, so a table is enough. canTransition() and allowedFrom() give a readable error in Ticket.transition(). Two moves need extra work, which is releaseAgent() on OPEN and RESOLVED, and assignTo() which needs an agent. Those are handled with two small checks in Ticket. If each status grew its own rules, such as different comment permissions, state classes would pay off, but today they would be ceremony.",
        level: "senior",
      },
    ],
  },
  title: "Helpdesk Ticketing System",
  order: 109,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Ticket Intake</strong>: A customer opens a ticket with a subject, a priority (<code>LOW</code>, <code>NORMAL</code>, <code>HIGH</code> or <code>URGENT</code>) and the skill needed to solve it, such as billing or network.</li>
              <li><strong>Lifecycle State Machine</strong>: A ticket moves through <code>OPEN</code>, <code>ASSIGNED</code>, <code>IN_PROGRESS</code>, <code>WAITING_ON_CUSTOMER</code>, <code>RESOLVED</code>, <code>CLOSED</code> and <code>REOPENED</code>. An explicit table lists every legal move, and any other move is rejected with <code>IllegalTransitionException</code> while the ticket stays untouched.</li>
              <li><strong>Agents with Skills and Capacity</strong>: Each agent has a set of skills and a maximum number of concurrent tickets. A ticket holds one slot from assignment until it is resolved or returned to the queue.</li>
              <li><strong>Pluggable Assignment</strong>: Round robin, least loaded and skill based strategies sit behind one <code>AssignmentStrategy</code> interface and can be swapped at runtime. Tickets that nobody could take wait in a queue that drains by priority first and age second.</li>
              <li><strong>SLA Deadlines</strong>: Each priority has a first-response window and a resolution window, measured on an injected clock. A deadline is at risk once 80 percent of its window has elapsed and breached when the window ends.</li>
              <li><strong>Escalation</strong>: An observer reacts to at-risk and breach events by raising the ticket priority or handing the ticket to a different agent.</li>
              <li><strong>Comments and Audit Trail</strong>: Every ticket keeps its comments, and every status change, assignment and escalation is appended to an audit trail with a timestamp and an actor.</li>
              <li><strong>Concurrency Safety</strong>: No ticket is assigned twice and no agent ever exceeds their capacity, even when many assigners and claimers run at once.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Persistence</strong>: Tickets, agents and the SLA heap live in memory so the focus stays on the object model and the locking.</li>
              <li><strong>No Business Hours and No SLA Pause</strong>: Windows are plain durations and the resolution clock keeps running while a ticket waits on the customer. Both are discussed as extensions.</li>
              <li><strong>No Intake Channels or Access Control</strong>: Email ingestion, chat widgets and role checks are left out, and the <code>actor</code> string in the audit trail is only a label.</li>
              <li><strong>No Background Scheduler</strong>: The driver calls <code>checkSla()</code> directly. A production system runs the same call from a periodic job or a delayed queue.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The helpdesk is a facade over two engines. One engine assigns tickets to agents, and the other tracks deadlines and escalates. The <code>Ticket</code> sits between them as the only object that owns a status. Every box mirrors a class in the Java blueprint, and the TypeScript and Python blueprints declare the same classes.</p>
          <AsciiDiagram diagram={`
Helpdesk Ticketing  ·  UML Class Diagram
===========================================================================================================================================

                                          ┌──────────────────────────────────────────────────┐
                                          │                     «facade»                     │
                                          │                     Helpdesk                     │
                                          ├──────────────────────────────────────────────────┤
                                          │ - clock: Clock                                   │
                                          │ - sla: SlaTracker                                │
                                          │ - dispatcher: Dispatcher                         │
                                          │ - tickets: Map<String, Ticket>                   │
                                          │ - numbers: AtomicInteger                         │
                                          ├──────────────────────────────────────────────────┤
                                          │ + createTicket(cust, subj, prio, skill): Ticket  │
                                          │ + assign(id): AssignOutcome                      │
                                          │ + claim(id, agentId): AssignOutcome              │
                                          │ + transition(id, to, actor): void                │
                                          │ + comment(id, author, text, byAgent): boolean    │
                                          │ + queuedTickets(): List<Ticket>                  │
                                          │ + assignQueued(): int                            │
                                          │ + checkSla(): int                                │
                                          │ + addAgent(a): void                              │
                                          │ + setStrategy(s): void                           │
                                          └──────────────────────────────────────────────────┘
                   ┌────────────────────────────────────────────────┼─────────────────────────────────────────────────┐
                     owns                                             owns                                              owns
                   ▼                                                ▼                                                 ▼
┌─────────────────────────────────────┐      ┌────────────────────────────────────────────┐      ┌────────────────────────────────────────┐
│             Dispatcher              │      │                   Ticket                   │      │               SlaTracker               │
├─────────────────────────────────────┤      ├────────────────────────────────────────────┤      ├────────────────────────────────────────┤
│ - agents: List<Agent>               │      │ - number: int                              │      │ - heap: PriorityQueue<SlaEvent>        │
│ - strategy: AssignmentStrategy      │      │ - customer: String                         │      │ - byTicket: Map<id, List<SlaEvent>>    │
├─────────────────────────────────────┤      │ - subject: String                          │      │ - listeners: List<SlaListener>         │
│ + assign(t): AssignOutcome          │      │ - skill: String                            │      │ - policy: SlaPolicy                    │
│ + reassign(t): AssignOutcome        │      │ - createdAt: long                          │      │ - clock: Clock                         │
│ + agent(id): Agent                  │      │ - clock: Clock                             │      │ - nextSeq: long                        │
│ + addAgent(a): void                 │      │ - priority: Priority                       │      ├────────────────────────────────────────┤
│ + setStrategy(s): void              │      │ - status: TicketStatus                     │      │ + armFirstResponse(t, p, from): void   │
│ - place(t, exclude): AssignOutcome  │      │ - assignee: Agent                          │      │ + armResolution(t, p, from): void      │
└─────────────────────────────────────┘      │ - firstRespondedAt: long                   │      │ + cancelFirstResponse(id): void        │
                                             │ - comments: List<Comment>                  │      │ + cancelAll(id): void                  │
                                             │ - audit: List<AuditEntry>                  │      │ + tick(): int                          │
                                             ├────────────────────────────────────────────┤      │ + addListener(l): void                 │
                                             │ + assignTo(agent, actor): AssignOutcome    │      └────────────────────────────────────────┘
                                             │ + reassignTo(next, actor): AssignOutcome   │
                                             │ + transition(to, actor): void              │
                                             │ + addComment(a, text, byAgent): boolean    │
                                             │ + raisePriority(target, reason): boolean   │
                                             │ + addAuditNote(actor, note): void          │
                                             │ + isSlaOpen(type): boolean                 │
                                             │ + isQueued(): boolean                      │
                                             └────────────────────────────────────────────┘
                   │                                                │                                                 │
                     uses                                             assignee                                          notifies
                   ▼                                                ▼                                                 ▼
┌─────────────────────────────────────┐      ┌────────────────────────────────────────────┐      ┌────────────────────────────────────────┐
│             «interface»             │      │                   Agent                    │      │              «interface»               │
│         AssignmentStrategy          │      ├────────────────────────────────────────────┤      │              SlaListener               │
├─────────────────────────────────────┤      │ - id: String                               │      ├────────────────────────────────────────┤
│ + pick(ticket, candidates): Agent   │      │ - capacity: int                            │      │ + onSlaEvent(ticket, type, now): void  │
└─────────────────────────────────────┘      │ - skills: Set<String>                      │      └────────────────────────────────────────┘
                   △                         │ - active: int                              │                           △
                   ┊                         ├────────────────────────────────────────────┤                           ┊
        implements ┊                         │ + hasSkill(s): boolean                     │                implements ┊
                   ┊                         │ + hasCapacity(): boolean                   │                           ┊
                   ┊                         │ + getActive(): int                         │                           ┊
                   ┊                         │ + tryReserve(): boolean                    │                           ┊
                   ┊                         │ + release(): void                          │                           ┊
                   ┊                         └────────────────────────────────────────────┘                           ┊
            ┌──────┴───────────────────┬──────────────────────────────┐                                               ┊
            ┊                          ┊                              ┊                                               ┊
┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────────────────────┐           ┌────────────────────────────────────────┐
│  RoundRobinStrategy  │   │ LeastLoadedStrategy  │   │      SkillBasedStrategy      │           │           EscalationObserver           │
├──────────────────────┤   ├──────────────────────┤   ├──────────────────────────────┤           ├────────────────────────────────────────┤
│ - cursor: int        │   │ + pick(t, c): Agent  │   │ - inner: AssignmentStrategy  │           │ - dispatcher: Dispatcher               │
├──────────────────────┤   └──────────────────────┘   ├──────────────────────────────┤           ├────────────────────────────────────────┤
│ + pick(t, c): Agent  │                              │ + pick(t, c): Agent          │           │ + onSlaEvent(ticket, type, now): void  │
└──────────────────────┘                              └──────────────────────────────┘           └────────────────────────────────────────┘

┌─────────────────────────────────────────┐      ┌───────────────────────────────────┐      ┌───────────────────────┐
│           TicketStateMachine            │      │             SlaPolicy             │      │       SlaEvent        │
├─────────────────────────────────────────┤      ├───────────────────────────────────┤      ├───────────────────────┤
│ - ALLOWED: Map<Status, Set<Status>>     │      │ + MINUTE: long                    │      │ + at, seq: long       │
├─────────────────────────────────────────┤      │ - windows: Map<Priority, long[]>  │      │ + ticket: Ticket      │
│ + canTransition(from, to): boolean      │      ├───────────────────────────────────┤      │ + type: SlaEventType  │
│ + allowedFrom(from): Set<TicketStatus>  │      │ + firstResponseWindow(p): long    │      │ + cancelled: boolean  │
└─────────────────────────────────────────┘      │ + resolutionWindow(p): long       │      └───────────────────────┘
                                                 │ + atRiskOffset(window): long      │
                                                 └───────────────────────────────────┘

┌─────────────────────────┐      ┌──────────────────────────┐      ┌────────────────┐      ┌────────────────────────────┐
│         Comment         │      │        AuditEntry        │      │  «interface»   │      │        ManualClock         │
├─────────────────────────┤      ├──────────────────────────┤      │     Clock      │      ├────────────────────────────┤
│ + at: long              │      │ + at: long               │      ├────────────────┤      │ - millis: AtomicLong       │
│ + author, text: String  │      │ + actor, action: String  │      │ + now(): long  │      ├────────────────────────────┤
│ + byAgent: boolean      │      ├──────────────────────────┤      └────────────────┘      │ + now(): long              │
└─────────────────────────┘      │ + format(): String       │                              │ + advanceMinutes(m): void  │
                                 └──────────────────────────┘                              └────────────────────────────┘

  Relationships not drawn above:
    Helpdesk registers EscalationObserver with SlaTracker. One Clock instance is shared by Helpdesk, Ticket and SlaTracker.
    Ticket asks TicketStateMachine before every status change, holds its assignee Agent, and owns lists of Comment and AuditEntry.
    SlaTracker keeps SlaEvent entries in its heap and reads the windows from SlaPolicy. SkillBasedStrategy wraps another AssignmentStrategy.
    EscalationObserver calls Dispatcher.reassign and Ticket.raisePriority. Dispatcher calls Ticket.assignTo and Ticket.reassignTo.

  Enums: Priority(LOW, NORMAL, HIGH, URGENT, next())  TicketStatus(OPEN, ASSIGNED, IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED, REOPENED)
         AssignOutcome(ASSIGNED, AGENT_FULL, NOT_ASSIGNABLE, NO_AGENT)  SlaEventType(FIRST_RESPONSE_AT_RISK, FIRST_RESPONSE_BREACHED,
         RESOLUTION_AT_RISK, RESOLUTION_BREACHED)  Also IllegalTransitionException, thrown by Ticket.transition for a move the table rejects.

  AHA (lock order): every Ticket method that changes state is synchronized, and inside it Agent.tryReserve() takes the Agent monitor
  for one short check and increment. Order is always Ticket then one Agent, never the reverse, so no cycle can form.
  AHA (SLA): SlaTracker.tick() peeks only the heap head, so a check costs O(k log n) for k due events instead of O(n) over every ticket.

  Legend:   ▼── owns or uses (the label on the line says which)    △┊── implements an interface    «sync» is omitted: Ticket mutators and Agent hasCapacity,
            tryReserve, release, getActive are synchronized in Java (locks in Python, not needed in TypeScript). Getters are omitted.
  Naming:   TypeScript uses the same names. Python uses snake_case methods and IllegalTransitionError. Only the heap differs:
            PriorityQueue in Java, heapq in Python, a small MinHeap in TypeScript.
`} />
          <ul>
            <li><strong>Facade spine</strong>: <code>Helpdesk</code> is the only class a caller needs. It creates tickets, arms their SLA events, owns the <code>Dispatcher</code> and the <code>SlaTracker</code>, and registers <code>EscalationObserver</code> as the tracker&rsquo;s listener.</li>
            <li><strong>Table instead of state classes</strong>: <code>TicketStateMachine</code> is a lookup table of legal moves. Every state behaves the same except for a few side effects, so one table is shorter and easier to audit than seven state classes.</li>
            <li><strong>Two seams</strong>: <code>AssignmentStrategy</code> decides who gets a ticket and <code>SlaListener</code> decides what happens when a deadline is at risk or missed. New policies plug into either one without touching <code>Helpdesk</code>.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Strategy Pattern (Assignment)</strong>:
              <code>AssignmentStrategy</code> has three implementations. <code>RoundRobinStrategy</code> rotates through the roster, <code>LeastLoadedStrategy</code> takes the agent with the fewest active tickets, and <code>SkillBasedStrategy</code> filters to agents who have the ticket&rsquo;s skill and then asks an inner strategy to choose. Because the skill filter wraps another strategy, skill matching and load balancing combine without a new class for every pairing, and <code>Dispatcher.setStrategy()</code> swaps the policy at runtime.
            </li>
            <li><strong>State Pattern (Table-Driven Ticket Lifecycle)</strong>:
              <code>TicketStateMachine</code> keeps the legal-transition table and <code>Ticket.transition()</code> consults it before every status change. This is the State pattern in its lightest form. The behavior tied to a transition is small, namely releasing the agent slot when a ticket returns to the queue or is resolved, and the facade cancelling or re-arming SLA events on resolve and reopen, so a table says it more plainly than seven state classes would.
            </li>
            <li><strong>Observer Pattern (SLA Events)</strong>:
              <code>SlaTracker</code> is the subject and <code>SlaListener</code> is the observer interface. <code>EscalationObserver</code> is the one registered listener, and a second listener such as a pager or a dashboard could be added without changing the tracker.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade Pattern</Link> (Helpdesk)</strong>:
              <code>Helpdesk</code> hides the dispatcher, the tracker and the ticket map behind a handful of calls, and it keeps the order of multi-step operations in one place, such as resolving a ticket and then cancelling its SLA events.
            </li>
            <li><strong>Dependency Injection (Clock)</strong>:
              Every class that needs the time takes a <code>Clock</code>. The demo injects <code>ManualClock</code> and advances it by hand, so SLA behavior is tested without sleeping and results are repeatable.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/interfacesegregation" className="content-internal-link">Interface Segregation Principle (ISP)</Link> (Narrow Contracts)</strong>:
              Each collaborator depends on one small contract. <code>Dispatcher</code> asks an <code>AssignmentStrategy</code> only to <code>pick</code> an agent, <code>SlaTracker</code> notifies a <code>SlaListener</code> only through <code>onSlaEvent</code>, and <code>Clock</code> exposes only <code>now</code>. <code>EscalationObserver</code> implements <code>SlaListener</code> alone, so it is never forced to provide assignment or timing methods it does not use.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Assignment, SLA Deadlines and Tie-Breaking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: scan the agents, scan the tickets</h3>
          <p>
            The simplest assignment walks the whole roster for every ticket, skips agents without capacity or skill, and keeps the best one. That costs <code>O(A)</code> per pick for <code>A</code> agents, and a pick that loses a race to another assigner is retried against the remaining agents. The simplest SLA check does the same over tickets, scanning every open ticket on every tick and comparing its deadlines with the clock. That costs <code>O(T)</code> per tick for <code>T</code> open tickets even when nothing is due. The blueprint keeps the scan for assignment because a support team has tens of agents, but it does not scan for deadlines.
          </p>
          <h3>Optimization 1: deadlines in a min-heap</h3>
          <p>
            Creating a ticket pushes four <code>SlaEvent</code> entries into one min-heap ordered by time, which are first response at risk, first response breached, resolution at risk and resolution breached. A tick only needs the next deadline, so it peeks the head, pops while the head is due, and stops at the first event in the future. Each push or pop is <code>O(log n)</code> for <code>n</code> events, so a tick that finds <code>k</code> due events costs <code>O(k log n)</code> plus the listener work, and a tick that finds none costs <code>O(1)</code>.
          </p>
          <p>
            Deadlines are never moved. Escalation changes the priority and the owner but not the promise already made to the customer, so a heap entry is only ever cancelled, never updated. Cancelling sets a flag on the event and the entry is skipped when it eventually reaches the head, which is called lazy deletion. A resolved ticket therefore leaves its remaining events in the heap, flagged as cancelled, until their original times pass.
          </p>
          <h3>Optimization 2: indexed agents instead of a scan</h3>
          <p>
            When the roster grows into the hundreds, keep one min-heap of agents per skill keyed by active count and then agent id. A pick reads the head of the ticket&rsquo;s skill heap in <code>O(log A)</code>, reserves a slot, and pushes a refreshed entry, and stale entries whose load has changed are discarded when they reach the head. An agent who has several skills appears in several heaps, so a reserve must refresh each of them. Per-skill round robin queues are cheaper still, at the cost of ignoring load. The <code>tryReserve()</code> check stays exactly as it is, because an index only suggests an agent.
          </p>
          <h3>Tie-breaking rules</h3>
          <ul>
            <li><strong>Queued tickets</strong>: highest priority first, then the oldest <code>createdAt</code>, then the lowest ticket number. A reopened ticket keeps its original age, so it does not go to the back of the line.</li>
            <li><strong>Least loaded agent</strong>: fewest active tickets, then the lowest agent id, so the choice is deterministic when loads are equal.</li>
            <li><strong>Round robin</strong>: the rotation resumes from the slot after the last agent picked, and agents without capacity are skipped over.</li>
            <li><strong>Equal deadlines</strong>: events with the same timestamp fire in arming order, using a sequence number as the second sort key. Without it, a millisecond clock would make ties common and the heap order would be arbitrary.</li>
          </ul>
          <h3>Complexity and the aha</h3>
          <ul>
            <li><strong>Assign a ticket</strong>: O(A) with the scan, O(log A) with per-skill heaps.</li>
            <li><strong>Arm a ticket&rsquo;s SLA</strong>: four heap pushes, O(log n).</li>
            <li><strong>SLA tick</strong>: O(k log n) for k due events.</li>
            <li><strong>Drain the queue</strong>: O(Q log Q) to sort Q queued tickets, plus one assignment each.</li>
          </ul>
          <p>
            The aha is that the SLA question is not &ldquo;which tickets are late&rdquo; but &ldquo;what is the next deadline&rdquo;, and a heap answers that by looking at one element. Because escalation never rewrites a deadline, the heap needs only push, pop and cancel, which keeps it simple.
          </p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>1. Create and Assign a Ticket</h3>
          <ol>
            <li>The caller invokes <code>createTicket(customer, subject, priority, skill)</code>. The ticket starts as <code>OPEN</code> with an audit entry, and <code>SlaTracker</code> arms four events from the current time using the priority&rsquo;s windows.</li>
            <li>The caller invokes <code>assign(ticketId)</code>, and <code>Dispatcher</code> copies the roster into a candidate pool.</li>
            <li>The active strategy picks an agent from the pool. If it returns nothing, <code>assign</code> returns <code>NO_AGENT</code> and the ticket stays queued.</li>
            <li>The dispatcher calls <code>Ticket.assignTo(agent, actor)</code>:
              <ol type="a">
                <li>Under the ticket&rsquo;s lock, check the table. A ticket that is not <code>OPEN</code> or <code>REOPENED</code> returns <code>NOT_ASSIGNABLE</code> before any capacity is touched.</li>
                <li>Call <code>agent.tryReserve()</code>. When the agent filled up in the meantime, return <code>AGENT_FULL</code>, and the dispatcher removes that agent from its pool and picks again.</li>
                <li>Otherwise record the owner, move the status to <code>ASSIGNED</code>, append the audit entry and return <code>ASSIGNED</code>.</li>
              </ol>
            </li>
          </ol>

          <h3>2. Work a Ticket Through Its Lifecycle</h3>
          <ol>
            <li>An agent or the customer calls <code>transition(ticketId, to, actor)</code>. The ticket looks up the move in <code>TicketStateMachine</code>. An illegal move throws <code>IllegalTransitionException</code> that lists the legal next states, and nothing changes.</li>
            <li>Moving to <code>OPEN</code> or <code>RESOLVED</code> releases the agent&rsquo;s slot and clears the owner. Moves between <code>ASSIGNED</code>, <code>IN_PROGRESS</code> and <code>WAITING_ON_CUSTOMER</code> keep the slot.</li>
            <li>The facade then reacts to the new status. <code>RESOLVED</code> cancels every pending SLA event, and <code>REOPENED</code> arms a fresh resolution deadline from the current time.</li>
            <li>The first comment written by an agent sets <code>firstRespondedAt</code> and cancels any first-response events that are still pending. Later comments only extend the trail.</li>
            <li>A <code>CLOSED</code> ticket has no outgoing moves, so a reopen attempt is rejected.</li>
          </ol>

          <h3>3. SLA Tick and Escalation</h3>
          <ol>
            <li>A periodic caller invokes <code>checkSla()</code>, which reads the clock once.</li>
            <li>Under the tracker&rsquo;s lock, <code>tick()</code> pops every event whose time is at or before now. Cancelled events are dropped silently and the rest are collected.</li>
            <li>After releasing the lock, each collected event goes to every listener. <code>EscalationObserver</code> first asks <code>ticket.isSlaOpen(type)</code>, because the ticket may have been resolved or answered since the event was popped, and ignores stale events.</li>
            <li>An at-risk event for either deadline raises the priority one level, up to <code>URGENT</code>.</li>
            <li>A first-response breach writes an audit note and asks the dispatcher to reassign the ticket to a different agent. When no other agent can take it, the priority is raised to <code>URGENT</code> instead.</li>
            <li>A resolution breach writes an audit note and raises the priority to <code>URGENT</code>.</li>
          </ol>

          <h3>4. Draining the Queue</h3>
          <ol>
            <li><code>assignQueued()</code> collects every <code>OPEN</code> or <code>REOPENED</code> ticket and sorts it by priority, then age, then ticket number.</li>
            <li>Each ticket goes through the same assignment loop as workflow 1. A ticket with no available agent stays queued and does not block the tickets behind it, since another ticket may need a different skill.</li>
          </ol>

          <h3>Failure Paths</h3>
          <ol>
            <li>An illegal transition throws and leaves status, owner, slot count and audit trail unchanged.</li>
            <li>A lost race for the last slot returns <code>AGENT_FULL</code> internally, and the dispatcher retries with the next candidate until one wins or the pool is empty.</li>
            <li>A claim on an already assigned ticket returns <code>NOT_ASSIGNABLE</code> and the claimer&rsquo;s capacity is untouched.</li>
            <li>An SLA event that fires after the ticket was resolved or answered is ignored and writes nothing.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <h3>Shared state and the races on it</h3>
          <p>
            Four pieces of state are shared. Each agent has an <code>active</code> counter, each ticket has a status, an owner and a priority, the tracker has one heap with its cancel index, and the round robin strategy has a cursor. Several races follow from that.
          </p>
          <ul>
            <li><strong>Two assigners, one agent</strong>: Both pick the same agent while that agent has one free slot. Both read &ldquo;has capacity&rdquo; and both increment, so the agent ends up over capacity.</li>
            <li><strong>Two agents, one ticket</strong>: Two agents claim the same <code>OPEN</code> ticket. Both pass the status check, so the ticket gets two owners and one agent leaks a slot.</li>
            <li><strong>Escalation versus resolution</strong>: The observer reassigns a ticket at the moment its agent resolves it, which could hand a resolved ticket to a new agent.</li>
            <li><strong>Two ticks</strong>: Two threads call <code>checkSla()</code> together and both fire the same breach, doubling the escalation.</li>
            <li><strong>A stale event</strong>: A deadline event is popped, then the agent replies before the observer runs, so the observer would escalate a ticket that no longer needs it.</li>
          </ul>
          <h3>The guards and where they sit</h3>
          <p>
            <code>Agent.tryReserve()</code> reads the counter and increments it inside one monitor in Java, one <code>threading.Lock</code> in Python, and one synchronous method in TypeScript. That removes the first race, and the loser gets <code>AGENT_FULL</code> and re-picks from the rest of its pool. <code>Ticket.assignTo()</code> runs the table check, the reserve and the owner update under the ticket&rsquo;s monitor (an <code>RLock</code> in Python), and it checks the table before reserving, so the loser of a claim returns <code>NOT_ASSIGNABLE</code> without ever touching an agent. Reassignment and every status change take the same ticket monitor, so the observer and the agent serialize, and <code>reassignTo()</code> refuses a ticket that is no longer <code>ASSIGNED</code> or <code>IN_PROGRESS</code>.
          </p>
          <p>
            <code>SlaTracker</code> guards its heap and cancel index with its own monitor. Popping an event under that monitor is the claim on it, so two concurrent ticks never receive the same event. The tracker collects due events, releases its lock, and only then calls listeners, because listeners take ticket and agent monitors. As a last guard, <code>isSlaOpen()</code> re-checks the ticket under its own monitor, which neutralizes a stale event. The remaining shared pieces use <code>ConcurrentHashMap</code>, <code>AtomicInteger</code> and a <code>CopyOnWriteArrayList</code> roster in Java, a small lock around the ticket map and counter in Python, and nothing extra in TypeScript, where the single-threaded event loop already runs each method to completion.
          </p>
          <h3>Lock order and deadlock avoidance</h3>
          <p>
            The rule is a ticket monitor first and then at most one agent monitor at a time. <code>Agent</code> never calls back into <code>Ticket</code>, so no thread can hold an agent monitor while waiting for a ticket monitor. Reassignment takes the new agent&rsquo;s monitor for the reserve and releases it, and then takes the old agent&rsquo;s monitor for the release, never both together. Two tickets swapping agents in opposite directions therefore cannot deadlock, because each thread holds only its own ticket and one agent at any instant. The tracker monitor is never held while a ticket or agent monitor is requested, and the round robin monitor only ever wraps agent reads.
          </p>
          <h3>What the blueprint does not guard</h3>
          <ul>
            <li><strong>Strategy snapshots are advisory</strong>: <code>hasCapacity()</code> and <code>getActive()</code> can be stale by the time a pick is used, which is why the real check is <code>tryReserve()</code> and why a failed reserve simply retries.</li>
            <li><strong>Facade steps are separate</strong>: <code>Helpdesk.transition()</code> changes the ticket and then cancels its SLA events as two steps. A tick can slip between them, and only the <code>isSlaOpen()</code> re-check keeps that harmless.</li>
            <li><strong>Queue draining works on a snapshot</strong>: A ticket can change state between listing and assigning, and it is simply reported as not assignable.</li>
            <li><strong>One process only</strong>: Monitors protect threads in one JVM. Two helpdesk nodes would each have their own heap, their own counters and their own idea of capacity.</li>
          </ul>
          <h3>Hardening for production</h3>
          <p>
            A database makes both checks conditional writes. A ticket row carries a <code>version</code> column and the assignment becomes <code>UPDATE tickets SET status = &#39;ASSIGNED&#39;, assignee = :agent, version = version + 1 WHERE id = :id AND version = :seen AND status IN (&#39;OPEN&#39;, &#39;REOPENED&#39;)</code>. Zero updated rows means another writer won, so the caller reloads and retries or gives up, which is optimistic locking. Capacity is <code>UPDATE agents SET active = active + 1 WHERE id = :agent AND active &lt; capacity</code>, which is the same compare-and-increment as <code>tryReserve()</code>, and both statements run in one transaction so a lost ticket update rolls the slot back. SLA events become rows indexed by due time, and workers claim them with <code>SELECT ... FOR UPDATE SKIP LOCKED</code> so several workers never fire the same event. Retried calls should carry an idempotency key, so a duplicate claim or transition is recognized instead of reapplied.
          </p>
          <h3>A test that exposes a broken guard</h3>
          <p>
            Start two threads behind a latch, one claiming a ticket for each of two agents, and repeat the round a few thousand times with fresh tickets. Assert that exactly one claim returns <code>ASSIGNED</code> and that the two agents together hold exactly one slot. If <code>assignTo()</code> reserved capacity before checking the table, or if <code>tryReserve()</code> lost its monitor, some round would show a leaked slot or an agent above its capacity.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Below is a clean, multi-language blueprint of the helpdesk. Each driver runs four scenes with an injected clock: the three strategies on one roster, queue ordering, a full lifecycle with SLA escalation and an audit trail, and a concurrent run where two agents claim one ticket and twelve assigners compete for the remaining slots.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A helpdesk combines a lifecycle state machine, a capacity-limited allocator and timed escalation. Each of those ideas appears on its own in other machine coding problems, so these are the best next reads.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/21-task-planner" className="content-internal-link">Task Planner (Jira-lite)</Link> models a task lifecycle with the State pattern and an observer, and its sprint capacity check is the same idea as an agent&rsquo;s concurrent ticket limit.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/77-oncall-pager" className="content-internal-link">On-Call Pager / Escalation System</Link> escalates an unacknowledged alert through tiers on a timeout, which is the closest relative of the SLA breach handling here.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> delivers messages over several channels with priority routing, and a helpdesk would use it to tell the customer and the agent when a ticket changes.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> allocates a limited resource atomically, the same reserve-or-fail step as <code>Agent.tryReserve()</code>.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> explains the lifecycle that <code>TicketStateMachine</code> encodes as a table.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes round robin, least loaded and skill based assignment interchangeable.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> lets <code>SlaTracker</code> notify escalation without knowing what escalation does.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> is the role <code>Helpdesk</code> plays over the dispatcher and the tracker.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> explains how retried claims and transitions avoid being applied twice.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing &amp; CQRS</Link> generalizes the append-only audit trail into the source of truth for ticket state.</li>
          </ul>
        </div>
      ),
    },
  ],
};
