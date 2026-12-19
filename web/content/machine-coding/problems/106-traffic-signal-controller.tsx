import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Traffic Signal Controller";
export const summary = "Design a four-way intersection controller with a state-pattern phase machine, mandatory all-red clearance, pedestrian and emergency-vehicle requests, a fail-safe flashing red mode, and one lock guarding every transition.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "State Pattern, Timers, Safety Invariants";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;

enum Axis {
    NORTH_SOUTH("NS"), EAST_WEST("EW");

    final String label;
    Axis(String label) { this.label = label; }
    Axis other() { return this == NORTH_SOUTH ? EAST_WEST : NORTH_SOUTH; }
}

enum Approach {
    NORTH(Axis.NORTH_SOUTH), SOUTH(Axis.NORTH_SOUTH), EAST(Axis.EAST_WEST), WEST(Axis.EAST_WEST);

    final Axis axis;
    Approach(Axis axis) { this.axis = axis; }
    boolean conflictsWith(Approach other) { return axis != other.axis; }
}

enum Light {
    RED('R'), YELLOW('Y'), GREEN('G'), FLASHING_RED('F');

    final char code;
    Light(char code) { this.code = code; }
    boolean proceeds() { return this == GREEN || this == YELLOW; }
}

class SignalHead {
    final Approach approach;
    private Light light = Light.RED;

    SignalHead(Approach approach) { this.approach = approach; }
    Light light() { return light; }
    void set(Light light) { this.light = light; }
}

// Immutable view of the intersection at one instant, safe to hand to observers.
final class Snapshot {
    final String phase;
    final Map<Approach, Light> lights;
    final boolean walk;

    Snapshot(String phase, Map<Approach, Light> lights, boolean walk) {
        this.phase = phase;
        this.lights = Collections.unmodifiableMap(new EnumMap<>(lights));
        this.walk = walk;
    }

    @Override public String toString() {
        StringBuilder sb = new StringBuilder();
        for (Approach a : Approach.values()) {
            sb.append(a.name().charAt(0)).append(':').append(lights.get(a).code).append(' ');
        }
        return sb.append("walk=").append(walk ? "on" : "off").toString();
    }
}

class Intersection {
    private final Map<Approach, SignalHead> heads = new EnumMap<>(Approach.class);
    private boolean walk;

    Intersection() {
        for (Approach a : Approach.values()) heads.put(a, new SignalHead(a));
    }

    // The one place the safety rule lives. Returns null when the picture is safe, else the reason.
    static String violation(Map<Approach, Light> lights, boolean walk) {
        if (lights.size() != Approach.values().length) return "every approach needs a light";
        for (Approach a : Approach.values()) {
            for (Approach b : Approach.values()) {
                if (a.ordinal() < b.ordinal() && a.conflictsWith(b)
                        && lights.get(a).proceeds() && lights.get(b).proceeds()) {
                    return a + " and " + b + " would both proceed";
                }
            }
        }
        if (walk) {
            for (Light light : lights.values()) {
                if (light != Light.RED) return "walk needs every approach red";
            }
        }
        return null;
    }

    void show(Map<Approach, Light> lights, boolean walk) {
        String problem = violation(lights, walk);
        if (problem != null) throw new IllegalStateException(problem);
        lights.forEach((approach, light) -> heads.get(approach).set(light));
        this.walk = walk;
    }

    Snapshot snapshot(String phase) {
        Map<Approach, Light> shown = new EnumMap<>(Approach.class);
        heads.forEach((approach, head) -> shown.put(approach, head.light()));
        return new Snapshot(phase, shown, walk);
    }
}

interface Clock { long nowMs(); }

class ManualClock implements Clock {
    private long now;
    public long nowMs() { return now; }
    void advance(long ms) { now += ms; }
}

interface TimingPlan { long greenMs(Axis axis, int waiting); }

class FixedTimePlan implements TimingPlan {
    private final long greenMs;
    FixedTimePlan(long greenMs) { this.greenMs = greenMs; }
    public long greenMs(Axis axis, int waiting) { return greenMs; }
}

// Sizes each green from the queue seen when it starts: a minimum plus a little per vehicle, capped.
class ActuatedPlan implements TimingPlan {
    private final long minMs, perVehicleMs, maxMs;

    ActuatedPlan(long minMs, long perVehicleMs, long maxMs) {
        this.minMs = minMs;
        this.perVehicleMs = perVehicleMs;
        this.maxMs = maxMs;
    }

    public long greenMs(Axis axis, int waiting) {
        return Math.min(maxMs, minMs + perVehicleMs * waiting);
    }
}

// Pending requests and detector counts. Not thread safe on its own: SignalController's lock guards it.
class PhaseContext {
    private final Deque<Axis> emergencies = new ArrayDeque<>();
    private final Map<Approach, Integer> waiting = new EnumMap<>(Approach.class);
    private final TimingPlan plan;
    private boolean pedestrianWaiting;

    PhaseContext(TimingPlan plan) { this.plan = plan; }

    void requestEmergency(Axis axis) { if (!emergencies.contains(axis)) emergencies.addLast(axis); }
    Axis emergencyAxis() { return emergencies.peekFirst(); }
    Axis takeEmergency() { return emergencies.pollFirst(); }

    void requestPedestrian() { pedestrianWaiting = true; }
    boolean takePedestrian() {
        boolean was = pedestrianWaiting;
        pedestrianWaiting = false;
        return was;
    }

    void vehicleDetected(Approach approach) { waiting.merge(approach, 1, Integer::sum); }

    GreenState green(Axis axis) {
        int queue = 0;
        for (Approach a : Approach.values()) {
            Integer served = a.axis == axis ? waiting.remove(a) : null;
            if (served != null) queue = Math.max(queue, served);
        }
        return new GreenState(axis, plan.greenMs(axis, queue));
    }
}

abstract class PhaseState {
    static final long YELLOW_MS = 4_000;
    static final long ALL_RED_MS = 2_000;
    static final long PEDESTRIAN_MS = 12_000;
    static final long EMERGENCY_HOLD_MS = 10_000;
    static final long FOREVER = Long.MAX_VALUE / 2;

    abstract String name();
    abstract long durationMs();
    abstract Map<Approach, Light> lights();
    abstract PhaseState next(PhaseContext ctx);

    boolean walk() { return false; }

    // Safety intervals are never cut short, so the default ignores the request until the phase ends.
    PhaseState onEmergency(Axis axis, PhaseContext ctx) { return this; }

    static Map<Approach, Light> show(Axis axis, Light on) {
        Map<Approach, Light> lights = new EnumMap<>(Approach.class);
        for (Approach a : Approach.values()) lights.put(a, a.axis == axis ? on : Light.RED);
        return lights;
    }

    static Map<Approach, Light> allShow(Light light) {
        Map<Approach, Light> lights = new EnumMap<>(Approach.class);
        for (Approach a : Approach.values()) lights.put(a, light);
        return lights;
    }
}

class GreenState extends PhaseState {
    private final Axis axis;
    private final long durationMs;

    GreenState(Axis axis, long durationMs) {
        this.axis = axis;
        this.durationMs = durationMs;
    }

    String name() { return axis.label + "_GREEN"; }
    long durationMs() { return durationMs; }
    Map<Approach, Light> lights() { return show(axis, Light.GREEN); }
    PhaseState next(PhaseContext ctx) { return new YellowState(axis); }

    @Override PhaseState onEmergency(Axis emergency, PhaseContext ctx) {
        if (emergency == axis) {
            ctx.takeEmergency();
            return new EmergencyState(axis);
        }
        return new YellowState(axis);
    }
}

class YellowState extends PhaseState {
    private final Axis axis;
    YellowState(Axis axis) { this.axis = axis; }

    String name() { return axis.label + "_YELLOW"; }
    long durationMs() { return YELLOW_MS; }
    Map<Approach, Light> lights() { return show(axis, Light.YELLOW); }
    PhaseState next(PhaseContext ctx) { return new AllRedState(axis); }
}

class AllRedState extends PhaseState {
    private final Axis cleared;
    AllRedState(Axis cleared) { this.cleared = cleared; }

    String name() { return "ALL_RED"; }
    long durationMs() { return ALL_RED_MS; }
    Map<Approach, Light> lights() { return allShow(Light.RED); }

    PhaseState next(PhaseContext ctx) {
        if (ctx.emergencyAxis() != null) return new EmergencyState(ctx.takeEmergency());
        if (ctx.takePedestrian()) return new PedestrianState(cleared.other());
        return ctx.green(cleared.other());
    }
}

class PedestrianState extends PhaseState {
    private final Axis resume;
    PedestrianState(Axis resume) { this.resume = resume; }

    String name() { return "PEDESTRIAN_WALK"; }
    long durationMs() { return PEDESTRIAN_MS; }
    Map<Approach, Light> lights() { return allShow(Light.RED); }
    @Override boolean walk() { return true; }

    PhaseState next(PhaseContext ctx) {
        if (ctx.emergencyAxis() != null) return new EmergencyState(ctx.takeEmergency());
        return ctx.green(resume);
    }
}

class EmergencyState extends PhaseState {
    private final Axis axis;
    EmergencyState(Axis axis) { this.axis = axis; }

    String name() { return axis.label + "_EMERGENCY"; }
    long durationMs() { return EMERGENCY_HOLD_MS; }
    Map<Approach, Light> lights() { return show(axis, Light.GREEN); }
    PhaseState next(PhaseContext ctx) { return new YellowState(axis); }

    @Override PhaseState onEmergency(Axis emergency, PhaseContext ctx) {
        if (emergency != axis) return this;
        ctx.takeEmergency();
        return new EmergencyState(axis);
    }
}

class FlashingRedState extends PhaseState {
    final String reason;
    FlashingRedState(String reason) { this.reason = reason; }

    String name() { return "FLASHING_RED"; }
    long durationMs() { return FOREVER; }
    Map<Approach, Light> lights() { return allShow(Light.FLASHING_RED); }
    PhaseState next(PhaseContext ctx) { return this; }
}

interface SignalListener { void phaseChanged(long atMs, Snapshot snapshot); }

class ConsoleLogger implements SignalListener {
    public void phaseChanged(long atMs, Snapshot s) {
        System.out.printf("t=%3ds  %-15s %s%n", atMs / 1000, s.phase, s);
    }
}

class SignalController {
    private final Intersection intersection = new Intersection();
    private final PhaseContext context;
    private final Clock clock;
    private final List<SignalListener> listeners = new ArrayList<>();
    private PhaseState state;
    private long phaseEndsAtMs;

    SignalController(TimingPlan plan, Clock clock) {
        this.context = new PhaseContext(plan);
        this.clock = clock;
    }

    synchronized void addListener(SignalListener listener) { listeners.add(listener); }

    // Power up in all red, so nobody has right of way until the first clearance interval ends.
    synchronized void start() { enter(new AllRedState(Axis.EAST_WEST)); }

    // Called by the timer thread. Requests wait in the context until this method applies them.
    synchronized void tick() {
        Axis emergency = context.emergencyAxis();
        if (emergency != null) {
            PhaseState preempted = state.onEmergency(emergency, context);
            if (preempted != state) enter(preempted);
        }
        if (clock.nowMs() >= phaseEndsAtMs) enter(state.next(context));
    }

    synchronized void requestPedestrian() { context.requestPedestrian(); }
    synchronized void requestEmergency(Approach from) { context.requestEmergency(from.axis); }
    synchronized void vehicleDetected(Approach from) { context.vehicleDetected(from); }

    // Flashing red gives nobody right of way, so it is safe from any phase and is applied at once.
    synchronized void reportFault(String reason) { enter(new FlashingRedState(reason)); }

    synchronized void reset() {
        if (state instanceof FlashingRedState) enter(new AllRedState(Axis.EAST_WEST));
    }

    synchronized Snapshot snapshot() { return intersection.snapshot(state.name()); }

    private void enter(PhaseState next) {
        try {
            intersection.show(next.lights(), next.walk());
        } catch (IllegalStateException violation) {
            // An unsafe picture never reaches the heads. The controller fails safe instead.
            next = new FlashingRedState("conflict monitor: " + violation.getMessage());
            intersection.show(next.lights(), next.walk());
        }
        state = next;
        phaseEndsAtMs = clock.nowMs() + next.durationMs();
        Snapshot snapshot = intersection.snapshot(next.name());
        for (SignalListener listener : listeners) listener.phaseChanged(clock.nowMs(), snapshot);
    }
}

public class Main {
    static int checked = 0;
    static int violations = 0;

    // Steps the manual clock one second at a time and checks the safety rule after every tick.
    static void run(ManualClock clock, SignalController controller, int seconds) {
        for (int i = 0; i < seconds; i++) {
            clock.advance(1_000);
            controller.tick();
            Snapshot s = controller.snapshot();
            checked++;
            if (Intersection.violation(s.lights, s.walk) != null) violations++;
        }
    }

    static void inParallel(Runnable... jobs) throws InterruptedException {
        List<Thread> threads = new ArrayList<>();
        for (Runnable job : jobs) {
            Thread t = new Thread(job);
            threads.add(t);
            t.start();
        }
        for (Thread t : threads) t.join();
    }

    public static void main(String[] args) throws Exception {
        System.out.println("== Fixed time: 30s green, 4s yellow, 2s all red ==");
        ManualClock clock = new ManualClock();
        SignalController controller = new SignalController(new FixedTimePlan(30_000), clock);
        controller.addListener(new ConsoleLogger());
        controller.start();
        run(clock, controller, 8);

        System.out.println("-- three pedestrians press the button at once");
        inParallel(controller::requestPedestrian, controller::requestPedestrian, controller::requestPedestrian);
        run(clock, controller, 52);

        System.out.println("-- ambulances approach from NORTH and SOUTH while EW is green");
        inParallel(() -> controller.requestEmergency(Approach.NORTH),
                   () -> controller.requestEmergency(Approach.SOUTH));
        run(clock, controller, 40);

        System.out.println("-- detector cabinet loses power");
        controller.reportFault("detector cabinet lost power");
        run(clock, controller, 5);
        controller.reset();
        run(clock, controller, 32);

        System.out.println("\\n== Vehicle actuated: 10s minimum, +2s per waiting vehicle, 40s maximum ==");
        ManualClock clock2 = new ManualClock();
        SignalController actuated = new SignalController(new ActuatedPlan(10_000, 2_000, 40_000), clock2);
        actuated.addListener(new ConsoleLogger());
        for (int i = 0; i < 6; i++) actuated.vehicleDetected(Approach.EAST);
        for (int i = 0; i < 4; i++) actuated.vehicleDetected(Approach.WEST);
        actuated.start();
        run(clock2, actuated, 60);

        System.out.println("\\n== Safety check ==");
        Map<Approach, Light> everyoneGreen = new EnumMap<>(Approach.class);
        for (Approach a : Approach.values()) everyoneGreen.put(a, Light.GREEN);
        try {
            new Intersection().show(everyoneGreen, false);
        } catch (IllegalStateException e) {
            System.out.println("Unsafe picture rejected: " + e.getMessage());
        }
        System.out.println("Snapshots checked: " + checked + ", conflicting greens seen: " + violations);
        if (violations != 0) throw new AssertionError("a conflicting green was shown");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
enum Axis { NORTH_SOUTH = "NS", EAST_WEST = "EW" }

const otherAxis = (axis: Axis): Axis => (axis === Axis.NORTH_SOUTH ? Axis.EAST_WEST : Axis.NORTH_SOUTH);

enum Approach { NORTH = "NORTH", SOUTH = "SOUTH", EAST = "EAST", WEST = "WEST" }

const APPROACHES: Approach[] = [Approach.NORTH, Approach.SOUTH, Approach.EAST, Approach.WEST];
const axisOf = (a: Approach): Axis => (a === Approach.NORTH || a === Approach.SOUTH ? Axis.NORTH_SOUTH : Axis.EAST_WEST);
const conflicts = (a: Approach, b: Approach): boolean => axisOf(a) !== axisOf(b);

enum Light { RED = "R", YELLOW = "Y", GREEN = "G", FLASHING_RED = "F" }

const proceeds = (light: Light): boolean => light === Light.GREEN || light === Light.YELLOW;

type Lights = Record<Approach, Light>;

class SignalHead {
  private current = Light.RED;
  constructor(readonly approach: Approach) {}
  get light(): Light { return this.current; }
  set(light: Light): void { this.current = light; }
}

// Immutable view of the intersection at one instant, safe to hand to observers.
interface Snapshot {
  readonly phase: string;
  readonly lights: Readonly<Lights>;
  readonly walk: boolean;
}

const render = (s: Snapshot): string =>
  APPROACHES.map((a) => \`\${a[0]}:\${s.lights[a]}\`).join(" ") + \` walk=\${s.walk ? "on" : "off"}\`;

class Intersection {
  private readonly heads = new Map<Approach, SignalHead>(
    APPROACHES.map((a): [Approach, SignalHead] => [a, new SignalHead(a)]),
  );
  private walking = false;

  // The one place the safety rule lives. Returns null when the picture is safe, else the reason.
  static violation(lights: Lights, walk: boolean): string | null {
    for (let i = 0; i < APPROACHES.length; i++) {
      for (let j = i + 1; j < APPROACHES.length; j++) {
        const a = APPROACHES[i];
        const b = APPROACHES[j];
        if (conflicts(a, b) && proceeds(lights[a]) && proceeds(lights[b])) {
          return \`\${a} and \${b} would both proceed\`;
        }
      }
    }
    if (walk && APPROACHES.some((a) => lights[a] !== Light.RED)) return "walk needs every approach red";
    return null;
  }

  show(lights: Lights, walk: boolean): void {
    const problem = Intersection.violation(lights, walk);
    if (problem !== null) throw new Error(problem);
    for (const a of APPROACHES) this.heads.get(a)!.set(lights[a]);
    this.walking = walk;
  }

  snapshot(phase: string): Snapshot {
    const lights = {} as Lights;
    for (const a of APPROACHES) lights[a] = this.heads.get(a)!.light;
    return { phase, lights, walk: this.walking };
  }
}

interface Clock { nowMs(): number; }

class ManualClock implements Clock {
  private now = 0;
  nowMs(): number { return this.now; }
  advance(ms: number): void { this.now += ms; }
}

interface TimingPlan { greenMs(axis: Axis, waiting: number): number; }

class FixedTimePlan implements TimingPlan {
  constructor(private readonly fixedMs: number) {}
  greenMs(_axis: Axis, _waiting: number): number { return this.fixedMs; }
}

// Sizes each green from the queue seen when it starts: a minimum plus a little per vehicle, capped.
class ActuatedPlan implements TimingPlan {
  constructor(private readonly minMs: number, private readonly perVehicleMs: number, private readonly maxMs: number) {}
  greenMs(_axis: Axis, waiting: number): number {
    return Math.min(this.maxMs, this.minMs + this.perVehicleMs * waiting);
  }
}

// Pending requests and detector counts. Only SignalController touches it, one call at a time.
class PhaseContext {
  private readonly emergencies: Axis[] = [];
  private readonly waiting = new Map<Approach, number>();
  private pedestrianWaiting = false;

  constructor(private readonly plan: TimingPlan) {}

  requestEmergency(axis: Axis): void { if (!this.emergencies.includes(axis)) this.emergencies.push(axis); }
  emergencyAxis(): Axis | undefined { return this.emergencies[0]; }
  takeEmergency(): Axis { return this.emergencies.shift()!; }

  requestPedestrian(): void { this.pedestrianWaiting = true; }
  takePedestrian(): boolean {
    const was = this.pedestrianWaiting;
    this.pedestrianWaiting = false;
    return was;
  }

  vehicleDetected(approach: Approach): void { this.waiting.set(approach, (this.waiting.get(approach) ?? 0) + 1); }

  green(axis: Axis): GreenState {
    let queue = 0;
    for (const a of APPROACHES) {
      if (axisOf(a) !== axis) continue;
      queue = Math.max(queue, this.waiting.get(a) ?? 0);
      this.waiting.delete(a);
    }
    return new GreenState(axis, this.plan.greenMs(axis, queue));
  }
}

const YELLOW_MS = 4_000;
const ALL_RED_MS = 2_000;
const PEDESTRIAN_MS = 12_000;
const EMERGENCY_HOLD_MS = 10_000;

function axisShows(axis: Axis, on: Light): Lights {
  const lights = {} as Lights;
  for (const a of APPROACHES) lights[a] = axisOf(a) === axis ? on : Light.RED;
  return lights;
}

function allShow(light: Light): Lights {
  const lights = {} as Lights;
  for (const a of APPROACHES) lights[a] = light;
  return lights;
}

abstract class PhaseState {
  abstract name(): string;
  abstract durationMs(): number;
  abstract lights(): Lights;
  abstract next(ctx: PhaseContext): PhaseState;

  walk(): boolean { return false; }

  // Safety intervals are never cut short, so the default ignores the request until the phase ends.
  onEmergency(_axis: Axis, _ctx: PhaseContext): PhaseState { return this; }
}

class GreenState extends PhaseState {
  constructor(private readonly axis: Axis, private readonly length: number) { super(); }

  name(): string { return \`\${this.axis}_GREEN\`; }
  durationMs(): number { return this.length; }
  lights(): Lights { return axisShows(this.axis, Light.GREEN); }
  next(_ctx: PhaseContext): PhaseState { return new YellowState(this.axis); }

  override onEmergency(emergency: Axis, ctx: PhaseContext): PhaseState {
    if (emergency === this.axis) {
      ctx.takeEmergency();
      return new EmergencyState(this.axis);
    }
    return new YellowState(this.axis);
  }
}

class YellowState extends PhaseState {
  constructor(private readonly axis: Axis) { super(); }

  name(): string { return \`\${this.axis}_YELLOW\`; }
  durationMs(): number { return YELLOW_MS; }
  lights(): Lights { return axisShows(this.axis, Light.YELLOW); }
  next(_ctx: PhaseContext): PhaseState { return new AllRedState(this.axis); }
}

class AllRedState extends PhaseState {
  constructor(private readonly cleared: Axis) { super(); }

  name(): string { return "ALL_RED"; }
  durationMs(): number { return ALL_RED_MS; }
  lights(): Lights { return allShow(Light.RED); }

  next(ctx: PhaseContext): PhaseState {
    if (ctx.emergencyAxis() !== undefined) return new EmergencyState(ctx.takeEmergency());
    if (ctx.takePedestrian()) return new PedestrianState(otherAxis(this.cleared));
    return ctx.green(otherAxis(this.cleared));
  }
}

class PedestrianState extends PhaseState {
  constructor(private readonly resume: Axis) { super(); }

  name(): string { return "PEDESTRIAN_WALK"; }
  durationMs(): number { return PEDESTRIAN_MS; }
  lights(): Lights { return allShow(Light.RED); }
  override walk(): boolean { return true; }

  next(ctx: PhaseContext): PhaseState {
    if (ctx.emergencyAxis() !== undefined) return new EmergencyState(ctx.takeEmergency());
    return ctx.green(this.resume);
  }
}

class EmergencyState extends PhaseState {
  constructor(private readonly axis: Axis) { super(); }

  name(): string { return \`\${this.axis}_EMERGENCY\`; }
  durationMs(): number { return EMERGENCY_HOLD_MS; }
  lights(): Lights { return axisShows(this.axis, Light.GREEN); }
  next(_ctx: PhaseContext): PhaseState { return new YellowState(this.axis); }

  override onEmergency(emergency: Axis, ctx: PhaseContext): PhaseState {
    if (emergency !== this.axis) return this;
    ctx.takeEmergency();
    return new EmergencyState(this.axis);
  }
}

class FlashingRedState extends PhaseState {
  constructor(readonly reason: string) { super(); }

  name(): string { return "FLASHING_RED"; }
  durationMs(): number { return Infinity; }
  lights(): Lights { return allShow(Light.FLASHING_RED); }
  next(_ctx: PhaseContext): PhaseState { return this; }
}

interface SignalListener { phaseChanged(atMs: number, snapshot: Snapshot): void; }

class ConsoleLogger implements SignalListener {
  phaseChanged(atMs: number, s: Snapshot): void {
    console.log(\`t=\${String(atMs / 1000).padStart(3)}s  \${s.phase.padEnd(15)} \${render(s)}\`);
  }
}

// One thread of control: every public method runs to completion before the next callback starts,
// and none of them awaits mid-transition, so the event loop is the lock.
class SignalController {
  private readonly intersection = new Intersection();
  private readonly context: PhaseContext;
  private readonly listeners: SignalListener[] = [];
  private state!: PhaseState;
  private phaseEndsAtMs = 0;

  constructor(plan: TimingPlan, private readonly clock: Clock) {
    this.context = new PhaseContext(plan);
  }

  addListener(listener: SignalListener): void { this.listeners.push(listener); }

  // Power up in all red, so nobody has right of way until the first clearance interval ends.
  start(): void { this.enter(new AllRedState(Axis.EAST_WEST)); }

  // Called by the timer. Requests wait in the context until this method applies them.
  tick(): void {
    const emergency = this.context.emergencyAxis();
    if (emergency !== undefined) {
      const preempted = this.state.onEmergency(emergency, this.context);
      if (preempted !== this.state) this.enter(preempted);
    }
    if (this.clock.nowMs() >= this.phaseEndsAtMs) this.enter(this.state.next(this.context));
  }

  requestPedestrian(): void { this.context.requestPedestrian(); }
  requestEmergency(from: Approach): void { this.context.requestEmergency(axisOf(from)); }
  vehicleDetected(from: Approach): void { this.context.vehicleDetected(from); }

  // Flashing red gives nobody right of way, so it is safe from any phase and is applied at once.
  reportFault(reason: string): void { this.enter(new FlashingRedState(reason)); }

  reset(): void {
    if (this.state instanceof FlashingRedState) this.enter(new AllRedState(Axis.EAST_WEST));
  }

  snapshot(): Snapshot { return this.intersection.snapshot(this.state.name()); }

  private enter(candidate: PhaseState): void {
    let next = candidate;
    try {
      this.intersection.show(next.lights(), next.walk());
    } catch (violation) {
      // An unsafe picture never reaches the heads. The controller fails safe instead.
      next = new FlashingRedState(\`conflict monitor: \${(violation as Error).message}\`);
      this.intersection.show(next.lights(), next.walk());
    }
    this.state = next;
    this.phaseEndsAtMs = this.clock.nowMs() + next.durationMs();
    const snapshot = this.intersection.snapshot(next.name());
    for (const listener of this.listeners) listener.phaseChanged(this.clock.nowMs(), snapshot);
  }
}

let checked = 0;
let violations = 0;

// Steps the manual clock one second at a time and checks the safety rule after every tick.
function run(clock: ManualClock, controller: SignalController, seconds: number): void {
  for (let i = 0; i < seconds; i++) {
    clock.advance(1_000);
    controller.tick();
    const s = controller.snapshot();
    checked++;
    if (Intersection.violation(s.lights, s.walk) !== null) violations++;
  }
}

function runDriver(): void {
  console.log("== Fixed time: 30s green, 4s yellow, 2s all red ==");
  const clock = new ManualClock();
  const controller = new SignalController(new FixedTimePlan(30_000), clock);
  controller.addListener(new ConsoleLogger());
  controller.start();
  run(clock, controller, 8);

  console.log("-- three pedestrians press the button at once");
  for (let i = 0; i < 3; i++) controller.requestPedestrian();
  run(clock, controller, 52);

  console.log("-- ambulances approach from NORTH and SOUTH while EW is green");
  controller.requestEmergency(Approach.NORTH);
  controller.requestEmergency(Approach.SOUTH);
  run(clock, controller, 40);

  console.log("-- detector cabinet loses power");
  controller.reportFault("detector cabinet lost power");
  run(clock, controller, 5);
  controller.reset();
  run(clock, controller, 32);

  console.log("\\n== Vehicle actuated: 10s minimum, +2s per waiting vehicle, 40s maximum ==");
  const clock2 = new ManualClock();
  const actuated = new SignalController(new ActuatedPlan(10_000, 2_000, 40_000), clock2);
  actuated.addListener(new ConsoleLogger());
  for (let i = 0; i < 6; i++) actuated.vehicleDetected(Approach.EAST);
  for (let i = 0; i < 4; i++) actuated.vehicleDetected(Approach.WEST);
  actuated.start();
  run(clock2, actuated, 60);

  console.log("\\n== Safety check ==");
  try {
    new Intersection().show(allShow(Light.GREEN), false);
  } catch (e) {
    console.log(\`Unsafe picture rejected: \${(e as Error).message}\`);
  }
  console.log(\`Snapshots checked: \${checked}, conflicting greens seen: \${violations}\`);
  if (violations !== 0) throw new Error("a conflicting green was shown");
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from enum import Enum
from typing import Dict, List, Optional


class Axis(Enum):
    NORTH_SOUTH = "NS"
    EAST_WEST = "EW"

    @property
    def other(self) -> "Axis":
        return Axis.EAST_WEST if self is Axis.NORTH_SOUTH else Axis.NORTH_SOUTH


class Approach(Enum):
    # Tuple values keep NORTH and SOUTH distinct members even though they share an axis.
    NORTH = ("N", Axis.NORTH_SOUTH)
    SOUTH = ("S", Axis.NORTH_SOUTH)
    EAST = ("E", Axis.EAST_WEST)
    WEST = ("W", Axis.EAST_WEST)

    @property
    def initial(self) -> str:
        return self.value[0]

    @property
    def axis(self) -> Axis:
        return self.value[1]

    def conflicts_with(self, other: "Approach") -> bool:
        return self.axis is not other.axis


class Light(Enum):
    RED = "R"
    YELLOW = "Y"
    GREEN = "G"
    FLASHING_RED = "F"

    @property
    def proceeds(self) -> bool:
        return self in (Light.GREEN, Light.YELLOW)


Lights = Dict[Approach, Light]


class SignalHead:
    def __init__(self, approach: Approach):
        self.approach = approach
        self.light = Light.RED


@dataclass(frozen=True)
class Snapshot:
    """Immutable view of the intersection at one instant, safe to hand to observers."""
    phase: str
    lights: Lights
    walk: bool

    def __str__(self) -> str:
        shown = " ".join(f"{a.initial}:{self.lights[a].value}" for a in Approach)
        return f"{shown} walk={'on' if self.walk else 'off'}"


class Intersection:
    def __init__(self):
        self._heads = {a: SignalHead(a) for a in Approach}
        self._walk = False

    @staticmethod
    def violation(lights: Lights, walk: bool) -> Optional[str]:
        """The one place the safety rule lives. None when the picture is safe, else the reason."""
        approaches = list(Approach)
        for i, a in enumerate(approaches):
            for b in approaches[i + 1:]:
                if a.conflicts_with(b) and lights[a].proceeds and lights[b].proceeds:
                    return f"{a.name} and {b.name} would both proceed"
        if walk and any(light is not Light.RED for light in lights.values()):
            return "walk needs every approach red"
        return None

    def show(self, lights: Lights, walk: bool) -> None:
        problem = Intersection.violation(lights, walk)
        if problem is not None:
            raise ValueError(problem)
        for approach, light in lights.items():
            self._heads[approach].light = light
        self._walk = walk

    def snapshot(self, phase: str) -> Snapshot:
        return Snapshot(phase, {a: h.light for a, h in self._heads.items()}, self._walk)


class ManualClock:
    def __init__(self):
        self._now = 0

    def now_ms(self) -> int:
        return self._now

    def advance(self, ms: int) -> None:
        self._now += ms


class TimingPlan(ABC):
    @abstractmethod
    def green_ms(self, axis: Axis, waiting: int) -> float:
        ...


class FixedTimePlan(TimingPlan):
    def __init__(self, green_ms: int):
        self._green_ms = green_ms

    def green_ms(self, axis: Axis, waiting: int) -> float:
        return self._green_ms


class ActuatedPlan(TimingPlan):
    """Sizes each green from the queue seen when it starts: a minimum plus a little per vehicle, capped."""

    def __init__(self, min_ms: int, per_vehicle_ms: int, max_ms: int):
        self._min_ms = min_ms
        self._per_vehicle_ms = per_vehicle_ms
        self._max_ms = max_ms

    def green_ms(self, axis: Axis, waiting: int) -> float:
        return min(self._max_ms, self._min_ms + self._per_vehicle_ms * waiting)


class PhaseContext:
    """Pending requests and detector counts. Not thread safe on its own: SignalController's lock guards it."""

    def __init__(self, plan: TimingPlan):
        self._plan = plan
        self._emergencies: "deque[Axis]" = deque()
        self._waiting: Dict[Approach, int] = {}
        self._pedestrian_waiting = False

    def request_emergency(self, axis: Axis) -> None:
        if axis not in self._emergencies:
            self._emergencies.append(axis)

    def emergency_axis(self) -> Optional[Axis]:
        return self._emergencies[0] if self._emergencies else None

    def take_emergency(self) -> Axis:
        return self._emergencies.popleft()

    def request_pedestrian(self) -> None:
        self._pedestrian_waiting = True

    def take_pedestrian(self) -> bool:
        was = self._pedestrian_waiting
        self._pedestrian_waiting = False
        return was

    def vehicle_detected(self, approach: Approach) -> None:
        self._waiting[approach] = self._waiting.get(approach, 0) + 1

    def green(self, axis: Axis) -> "GreenState":
        queue = 0
        for approach in Approach:
            if approach.axis is axis:
                queue = max(queue, self._waiting.pop(approach, 0))
        return GreenState(axis, self._plan.green_ms(axis, queue))


YELLOW_MS = 4_000
ALL_RED_MS = 2_000
PEDESTRIAN_MS = 12_000
EMERGENCY_HOLD_MS = 10_000


def axis_shows(axis: Axis, on: Light) -> Lights:
    return {a: on if a.axis is axis else Light.RED for a in Approach}


def all_show(light: Light) -> Lights:
    return {a: light for a in Approach}


class PhaseState(ABC):
    @abstractmethod
    def name(self) -> str:
        ...

    @abstractmethod
    def duration_ms(self) -> float:
        ...

    @abstractmethod
    def lights(self) -> Lights:
        ...

    @abstractmethod
    def next(self, ctx: PhaseContext) -> "PhaseState":
        ...

    def walk(self) -> bool:
        return False

    def on_emergency(self, axis: Axis, ctx: PhaseContext) -> "PhaseState":
        """Safety intervals are never cut short, so the default ignores the request until the phase ends."""
        return self


class GreenState(PhaseState):
    def __init__(self, axis: Axis, length_ms: float):
        self._axis = axis
        self._length_ms = length_ms

    def name(self) -> str:
        return f"{self._axis.value}_GREEN"

    def duration_ms(self) -> float:
        return self._length_ms

    def lights(self) -> Lights:
        return axis_shows(self._axis, Light.GREEN)

    def next(self, ctx: PhaseContext) -> PhaseState:
        return YellowState(self._axis)

    def on_emergency(self, axis: Axis, ctx: PhaseContext) -> PhaseState:
        if axis is self._axis:
            ctx.take_emergency()
            return EmergencyState(self._axis)
        return YellowState(self._axis)


class YellowState(PhaseState):
    def __init__(self, axis: Axis):
        self._axis = axis

    def name(self) -> str:
        return f"{self._axis.value}_YELLOW"

    def duration_ms(self) -> float:
        return YELLOW_MS

    def lights(self) -> Lights:
        return axis_shows(self._axis, Light.YELLOW)

    def next(self, ctx: PhaseContext) -> PhaseState:
        return AllRedState(self._axis)


class AllRedState(PhaseState):
    def __init__(self, cleared: Axis):
        self._cleared = cleared

    def name(self) -> str:
        return "ALL_RED"

    def duration_ms(self) -> float:
        return ALL_RED_MS

    def lights(self) -> Lights:
        return all_show(Light.RED)

    def next(self, ctx: PhaseContext) -> PhaseState:
        if ctx.emergency_axis() is not None:
            return EmergencyState(ctx.take_emergency())
        if ctx.take_pedestrian():
            return PedestrianState(self._cleared.other)
        return ctx.green(self._cleared.other)


class PedestrianState(PhaseState):
    def __init__(self, resume: Axis):
        self._resume = resume

    def name(self) -> str:
        return "PEDESTRIAN_WALK"

    def duration_ms(self) -> float:
        return PEDESTRIAN_MS

    def lights(self) -> Lights:
        return all_show(Light.RED)

    def walk(self) -> bool:
        return True

    def next(self, ctx: PhaseContext) -> PhaseState:
        if ctx.emergency_axis() is not None:
            return EmergencyState(ctx.take_emergency())
        return ctx.green(self._resume)


class EmergencyState(PhaseState):
    def __init__(self, axis: Axis):
        self._axis = axis

    def name(self) -> str:
        return f"{self._axis.value}_EMERGENCY"

    def duration_ms(self) -> float:
        return EMERGENCY_HOLD_MS

    def lights(self) -> Lights:
        return axis_shows(self._axis, Light.GREEN)

    def next(self, ctx: PhaseContext) -> PhaseState:
        return YellowState(self._axis)

    def on_emergency(self, axis: Axis, ctx: PhaseContext) -> PhaseState:
        if axis is not self._axis:
            return self
        ctx.take_emergency()
        return EmergencyState(self._axis)


class FlashingRedState(PhaseState):
    def __init__(self, reason: str):
        self.reason = reason

    def name(self) -> str:
        return "FLASHING_RED"

    def duration_ms(self) -> float:
        return float("inf")

    def lights(self) -> Lights:
        return all_show(Light.FLASHING_RED)

    def next(self, ctx: PhaseContext) -> PhaseState:
        return self


class SignalListener(ABC):
    @abstractmethod
    def phase_changed(self, at_ms: int, snapshot: Snapshot) -> None:
        ...


class ConsoleLogger(SignalListener):
    def phase_changed(self, at_ms: int, snapshot: Snapshot) -> None:
        print(f"t={at_ms // 1000:3d}s  {snapshot.phase:<15} {snapshot}")


class SignalController:
    def __init__(self, plan: TimingPlan, clock: ManualClock):
        self._intersection = Intersection()
        self._context = PhaseContext(plan)
        self._clock = clock
        self._listeners: List[SignalListener] = []
        self._state: Optional[PhaseState] = None  # set by start()
        self._phase_ends_at_ms: float = 0
        self._lock = threading.RLock()  # one lock guards the state, the requests and the heads

    def add_listener(self, listener: SignalListener) -> None:
        with self._lock:
            self._listeners.append(listener)

    def start(self) -> None:
        """Power up in all red, so nobody has right of way until the first clearance interval ends."""
        with self._lock:
            self._enter(AllRedState(Axis.EAST_WEST))

    def tick(self) -> None:
        """Called by the timer thread. Requests wait in the context until this method applies them."""
        with self._lock:
            emergency = self._context.emergency_axis()
            if emergency is not None:
                preempted = self._state.on_emergency(emergency, self._context)
                if preempted is not self._state:
                    self._enter(preempted)
            if self._clock.now_ms() >= self._phase_ends_at_ms:
                self._enter(self._state.next(self._context))

    def request_pedestrian(self) -> None:
        with self._lock:
            self._context.request_pedestrian()

    def request_emergency(self, source: Approach) -> None:
        with self._lock:
            self._context.request_emergency(source.axis)

    def vehicle_detected(self, source: Approach) -> None:
        with self._lock:
            self._context.vehicle_detected(source)

    def report_fault(self, reason: str) -> None:
        """Flashing red gives nobody right of way, so it is safe from any phase and is applied at once."""
        with self._lock:
            self._enter(FlashingRedState(reason))

    def reset(self) -> None:
        with self._lock:
            if isinstance(self._state, FlashingRedState):
                self._enter(AllRedState(Axis.EAST_WEST))

    def snapshot(self) -> Snapshot:
        with self._lock:
            return self._intersection.snapshot(self._state.name())

    def _enter(self, candidate: PhaseState) -> None:
        nxt = candidate
        try:
            self._intersection.show(nxt.lights(), nxt.walk())
        except ValueError as violation:
            # An unsafe picture never reaches the heads. The controller fails safe instead.
            nxt = FlashingRedState(f"conflict monitor: {violation}")
            self._intersection.show(nxt.lights(), nxt.walk())
        self._state = nxt
        self._phase_ends_at_ms = self._clock.now_ms() + nxt.duration_ms()
        snapshot = self._intersection.snapshot(nxt.name())
        for listener in self._listeners:
            listener.phase_changed(self._clock.now_ms(), snapshot)


checked = 0
violations = 0


def run(clock: ManualClock, controller: SignalController, seconds: int) -> None:
    """Steps the manual clock one second at a time and checks the safety rule after every tick."""
    global checked, violations
    for _ in range(seconds):
        clock.advance(1_000)
        controller.tick()
        s = controller.snapshot()
        checked += 1
        if Intersection.violation(s.lights, s.walk) is not None:
            violations += 1


def in_parallel(*jobs) -> None:
    threads = [threading.Thread(target=job) for job in jobs]
    for t in threads:
        t.start()
    for t in threads:
        t.join()


if __name__ == "__main__":
    print("== Fixed time: 30s green, 4s yellow, 2s all red ==")
    clock = ManualClock()
    controller = SignalController(FixedTimePlan(30_000), clock)
    controller.add_listener(ConsoleLogger())
    controller.start()
    run(clock, controller, 8)

    print("-- three pedestrians press the button at once")
    in_parallel(*[controller.request_pedestrian] * 3)
    run(clock, controller, 52)

    print("-- ambulances approach from NORTH and SOUTH while EW is green")
    in_parallel(lambda: controller.request_emergency(Approach.NORTH),
                lambda: controller.request_emergency(Approach.SOUTH))
    run(clock, controller, 40)

    print("-- detector cabinet loses power")
    controller.report_fault("detector cabinet lost power")
    run(clock, controller, 5)
    controller.reset()
    run(clock, controller, 32)

    print("\\n== Vehicle actuated: 10s minimum, +2s per waiting vehicle, 40s maximum ==")
    clock2 = ManualClock()
    actuated = SignalController(ActuatedPlan(10_000, 2_000, 40_000), clock2)
    actuated.add_listener(ConsoleLogger())
    for _ in range(6):
        actuated.vehicle_detected(Approach.EAST)
    for _ in range(4):
        actuated.vehicle_detected(Approach.WEST)
    actuated.start()
    run(clock2, actuated, 60)

    print("\\n== Safety check ==")
    try:
        Intersection().show(all_show(Light.GREEN), False)
    except ValueError as e:
        print(f"Unsafe picture rejected: {e}")
    print(f"Snapshots checked: {checked}, conflicting greens seen: {violations}")
    assert violations == 0, "a conflicting green was shown"
`;

export const content: ProblemContent = {
  slug: "106-traffic-signal-controller",
  quickCard: {
    kind: "lld",
    entities: [
      "SignalController",
      "PhaseState",
      "Intersection",
      "PhaseContext",
      "TimingPlan",
      "SignalListener",
    ],
    patterns: [
      { pattern: "State", where: "Each `PhaseState` subclass owns its lights, duration and `next()`, so `SignalController` never branches on the phase." },
      { pattern: "Strategy", where: "`TimingPlan` sizes every green, so `FixedTimePlan` and `ActuatedPlan` swap without touching safety code." },
      { pattern: "Observer", where: "`SignalListener` gets a `Snapshot` on every phase change for logs and remote monitoring." },
    ],
    keyIdea: "Every lamp picture passes one check, `Intersection.violation()`, so conflicting approaches never proceed together. Yellow and all red are fixed intervals, so only green length is tunable and timing plans cannot break safety.",
    hazard: "Timer, sensor, button and emergency threads racing. Callers only queue requests and `tick()` alone changes phase, all under one lock, so no press is lost and no half-applied picture is visible.",
    extensions: [
      "Green waves: offset each intersection's cycle start by distance over speed so a platoon meets green lights.",
      "Adaptive timing: a `TimingPlan` that re-reads queue length during the green and gaps out early.",
      "Remote monitoring: a listener sends each `Snapshot` as a heartbeat and a missed beat forces flashing red.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "An ambulance is requested from the north while east west is green. Trace exactly what the lights do and why it is safe.",
        answer: "requestEmergency() only queues the axis in PhaseContext. On the next tick(), the controller asks the current state through onEmergency(). GreenState for the other axis returns a new YellowState, so the green is not cut off abruptly. Then AllRedState.next() sees emergencyAxis() and enters EmergencyState for north south. Every picture still goes through Intersection.violation(), so conflicting approaches never proceed together. The cost is a delay of about 6 seconds of yellow and all red.",
        level: "senior",
      },
      {
        question: "Why does the design ignore an emergency during yellow, all red and pedestrian walk?",
        answer: "PhaseState.onEmergency() defaults to returning this, so only GreenState and EmergencyState override it. Yellow and all red are clearance intervals that protect cars already in the junction, and cutting them short is the classic crash cause. PedestrianState also holds for its 12 seconds. The request stays queued in PhaseContext, and the next() of AllRedState or PedestrianState picks it up. The price is a bounded wait, which a test can assert.",
        level: "senior",
      },
      {
        question: "How do you test the 30 second green cycle and the ambulance race without sleeping or flaky threads?",
        answer: "SignalController takes a Clock and the demo uses ManualClock. The test advances one second and calls tick(), then checks controller.snapshot() against Intersection.violation(). The demo's run() does that for every second and counts violations, which must stay zero. For races, inParallel() fires three requestPedestrian() calls and two requestEmergency() calls together. They only enqueue under the controller lock, so the outcome is deterministic once tick() runs.",
        level: "senior",
      },
      {
        question: "Where does the safety rule live, and what happens if a new PhaseState has a bug and asks for two greens?",
        answer: "The rule lives in one static method, Intersection.violation(), and show() throws IllegalStateException before touching any SignalHead. SignalController.enter() catches that, replaces the next state with a FlashingRedState carrying the conflict message, and shows that instead. So a buggy state degrades to all flashing red, not to a crash. The tradeoff is that the bug is visible only as a stuck intersection, so the listener log must carry the reason string.",
        level: "staff",
      },
      {
        question: "Listeners are called inside enter() while the controller lock is held. What goes wrong and how would you fix it?",
        answer: "A slow SignalListener, such as one that posts to a remote monitor, blocks tick() and every request call, so phase changes can run late. Because lights change before the listener loop, the picture stays safe but timing drifts. Fix it by copying the Snapshot and listener list inside the lock, then notifying after releasing it, or by handing snapshots to a bounded queue with a worker thread. The cost is that listeners may see snapshots slightly after the change.",
        level: "staff",
      },
      {
        question: "Why are phases State classes and the timing a TimingPlan Strategy, rather than one class with a switch?",
        answer: "State classes own lights, duration and next() so SignalController.tick() never branches on the phase. Adding a new phase, such as a protected left turn, means one new class and a change to the next() that leads into it. TimingPlan only answers how long a green lasts, from FixedTimePlan or ActuatedPlan, and cannot touch yellow, all red or the safety check. Mixing them would let a tuning change break clearance time.",
        level: "senior",
      },
      {
        question: "We now control 50 intersections that must coordinate green waves. What in this design helps and what would you change?",
        answer: "Each SignalController is self contained with its own lock, clock and state, so 50 of them scale independently. For a green wave, give each one a start offset of distance over speed and start it with a delayed start() instead of the immediate AllRedState. Share one Clock source so offsets stay aligned. The risk is clock drift between devices, so a heartbeat listener should force flashing red through reportFault() if a controller loses sync.",
        level: "staff",
      },
    ],
  },
  title: "Traffic Signal Controller",
  order: 106,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <p>
              The controller runs one four-way intersection. Its job is to hand out right of way in turns, and to make it impossible for two crossing streams of traffic to be released together.
            </p>
            <ul>
              <li><strong>Signal Heads and Axes</strong>: One <code>SignalHead</code> per approach (north, south, east, west) showing red, yellow, green or flashing red. North and south share an axis, east and west share an axis, and the two axes conflict.</li>
              <li><strong>State-Pattern Phase Machine</strong>: Each phase is an object that knows which lights it shows, how long it lasts and which phase comes next.</li>
              <li><strong>Mandatory Clearance</strong>: Every change of right of way passes through a 4 second yellow and a 2 second all-red interval. Neither is ever shortened.</li>
              <li><strong>One Safety Invariant</strong>: Two conflicting approaches are never green or yellow together, and the walk lamp is never lit while any vehicle approach is not red. One method enforces it for every state.</li>
              <li><strong>Pedestrian Requests</strong>: A button press is queued and served at the next safe phase boundary by an exclusive walk phase. Repeated presses collapse into one request.</li>
              <li><strong>Emergency Preemption</strong>: An emergency vehicle gets right of way by passing through yellow and all-red first, never by jumping straight to a conflicting green.</li>
              <li><strong>Fail-Safe Mode</strong>: A reported fault, or any attempt to show an unsafe picture, drops every head to flashing red until a technician resets the controller.</li>
              <li><strong>Pluggable Timing</strong>: A fixed-time plan and a simplified vehicle-actuated plan sit behind one interface.</li>
              <li><strong>Thread-Safe Entry Points</strong>: A timer, detectors, pedestrian buttons and the preemption receiver all call in from different threads.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <p>
              The design stays small enough to finish in an interview, so several real controller features are deliberately left out.
            </p>
            <ul>
              <li><strong>No Protected Left Turns</strong>: Each phase serves the through and turning movements of one axis together. Adding left-turn phases means more <code>PhaseState</code> subclasses and a richer conflict table, not a different design.</li>
              <li><strong>No Real Hardware</strong>: Lamp drivers, load switches and the independent hardware conflict monitor are represented by <code>SignalHead</code> objects and the software check in <code>Intersection</code>.</li>
              <li><strong>No Network of Intersections</strong>: Green waves, remote monitoring and heartbeats are extensions, not part of the blueprint.</li>
              <li><strong>No Pedestrian Countdown</strong>: The 12 second walk phase covers the walk and the pedestrian clearance as one interval with the walk lamp lit throughout.</li>
              <li><strong>No Gap-Out Detectors</strong>: The actuated plan sizes a green once when it starts. A real controller re-reads detectors during the green.</li>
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
          <h3>How the Classes Fit Together</h3>
          <p>The controller owns the lamps, the queue of pending requests and a single current phase. Each phase is a small object that says which lights it wants, how long it lasts and what follows it. The lamps accept a new picture only through one checked method, which is where the safety rule lives. Every field and method in the diagram mirrors the Java blueprint.</p>
          <AsciiDiagram diagram={`
Traffic Signal Controller  ·  UML Class Diagram
==============================================================================================================================

                                 ┌──────────────────────────────────────────────────────────┐
                                 │ SignalController   «every public method holds one lock»  │
                                 ├──────────────────────────────────────────────────────────┤
                                 │ - intersection: Intersection                             │
                                 │ - context: PhaseContext                                  │
                                 │ - clock: Clock                                           │
                                 │ - state: PhaseState                                      │
                                 │ - phaseEndsAtMs: long                                    │
                                 │ - listeners: List<SignalListener>                        │
                                 ├──────────────────────────────────────────────────────────┤
                                 │ + start(): void                                          │
                                 │ + tick(): void                                           │
                                 │ + requestPedestrian(): void                              │
                                 │ + requestEmergency(from): void                           │
                                 │ + vehicleDetected(from): void                            │
                                 │ + reportFault(reason): void                              │
                                 │ + reset(): void                                          │
                                 │ + snapshot(): Snapshot                                   │
                                 │ + addListener(listener): void                            │
                                 │ - enter(next): void                                      │
                                 └─────────────────────────────┬────────────────────────────┘
                                                               │
                   ┌───────────────────────────────────────────┼───────────────────────────────────────────┐
                   │ owns ◆                                    │ holds the current phase                   │ owns ◆
                   ▼                                           ▼                                           ▼
┌────────────────────────────────────┐   ┌──────────────────────────────────────────┐   ┌────────────────────────────────────┐
│ Intersection                       │   │ «abstract»  PhaseState                   │   │ PhaseContext                       │
├────────────────────────────────────┤   ├──────────────────────────────────────────┤   ├────────────────────────────────────┤
│ - heads: Map<Approach, SignalHead> │   │ + name(): String                         │   │ - emergencies: Deque<Axis>         │
│ - walk: boolean                    │   │ + durationMs(): long                     │   │ - waiting: Map<Approach, int>      │
├────────────────────────────────────┤   │ + lights(): Map<Approach, Light>         │   │ - pedestrianWaiting: boolean       │
│ + show(lights, walk): void         │   │ + walk(): boolean                        │   │ - plan: TimingPlan                 │
│ + snapshot(phase): Snapshot        │   │ + next(ctx): PhaseState                  │   ├────────────────────────────────────┤
│ + violation(lights, walk): String  │   │ + onEmergency(axis, ctx): PhaseState     │   │ + requestEmergency(axis): void     │
│      «static, the safety rule»     │   │ ~ show(axis, on): Map  «static»          │   │ + emergencyAxis(): Axis            │
└────────────────────────────────────┘   │ ~ allShow(light): Map  «static»          │   │ + takeEmergency(): Axis            │
                   │                     └──────────────────────────────────────────┘   │ + requestPedestrian(): void        │
                   │ owns four ◆                               △                        │ + takePedestrian(): boolean        │
                   │                                           ┊ inheritance            │ + vehicleDetected(approach): void  │
                   │                                           ┊                        │ + green(axis): GreenState          │
                   │                                           ┊                        └────────────────────────────────────┘
                   │                                           ┊                                           │
                   │                                           ┊                                           │ sizes each green
                   ▼                                           ┊                                           ▼
┌────────────────────────────────────┐                         ┊                        ┌────────────────────────────────────┐
│ SignalHead                         │                         ┊                        │ «interface»  TimingPlan            │
├────────────────────────────────────┤                         ┊                        ├────────────────────────────────────┤
│ - approach: Approach               │                         ┊                        │ + greenMs(axis, waiting): long     │
│ - light: Light                     │                         ┊                        ├────────────────────────────────────┤
├────────────────────────────────────┤                         ┊                        │ implemented by:                    │
│ + light(): Light                   │                         ┊                        │ FixedTimePlan(greenMs)             │
│ + set(light): void                 │                         ┊                        │ ActuatedPlan(min, perVehicle, max) │
└────────────────────────────────────┘                         ┊                        └────────────────────────────────────┘
                                                               ┊
                                                               ┊
                                                               ┊
┌────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ extends PhaseState  (each subclass knows its lights, its duration and its next phase)                                      │
├────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ GreenState(axis, durationMs)  axis GREEN        next: YellowState(axis)                                                    │
│                               onEmergency: same axis EmergencyState, other axis YellowState(axis)                          │
│ YellowState(axis)             axis YELLOW       next: AllRedState(axis)                                                    │
│ AllRedState(cleared)          all RED           next: EmergencyState, else PedestrianState, else green(cleared.other())    │
│ PedestrianState(resume)       all RED + walk    next: EmergencyState, else green(resume)                                   │
│ EmergencyState(axis)          axis GREEN        next: YellowState(axis)                                                    │
│                               onEmergency: same axis restarts the hold, other axis waits                                   │
│ FlashingRedState(reason)      all FLASHING_RED  next: itself, duration forever                                             │
│ (EmergencyState and PedestrianState are chosen only when a request is queued)                                              │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘


┌────────────────────────────────────┐   ┌──────────────────────────────────────────┐   ┌────────────────────────────────────┐
│ «interface»  Clock                 │   │ «interface»  SignalListener              │   │ Snapshot  «immutable»              │
├────────────────────────────────────┤   ├──────────────────────────────────────────┤   ├────────────────────────────────────┤
│ + nowMs(): long                    │   │ + phaseChanged(atMs, snapshot): void     │   │ + phase: String                    │
├────────────────────────────────────┤   ├──────────────────────────────────────────┤   │ + lights: Map<Approach, Light>     │
│ implemented by:                    │   │ implemented by:                          │   │ + walk: boolean                    │
│ ManualClock  - now: long           │   │ ConsoleLogger                            │   └────────────────────────────────────┘
│              + advance(ms): void   │   └──────────────────────────────────────────┘
└────────────────────────────────────┘


┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ «enums»                                                                                      │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Axis      NORTH_SOUTH, EAST_WEST                + other(): Axis                              │
│ Approach  NORTH, SOUTH, EAST, WEST              + axis: Axis, conflictsWith(other): bool     │
│ Light     RED, YELLOW, GREEN, FLASHING_RED      + proceeds(): bool                           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘

AHA: Intersection.violation() is the only place that knows two conflicting approaches must never proceed together.
Every picture a PhaseState wants to show passes through Intersection.show(), so a buggy state fails safe and never reaches the lamps.

Legend:   ◆── owns (composition)    △┊ inheritance or implements    ▼ uses or holds    ~ package helper    + visible to collaborators
SignalController also holds the Clock and the SignalListener list (see its fields) and hands Snapshot values to the listeners.
Timing constants: YELLOW_MS 4000, ALL_RED_MS 2000, PEDESTRIAN_MS 12000, EMERGENCY_HOLD_MS 10000 (milliseconds).
Names follow the Java blueprint. TypeScript and Python keep the same classes and use their own casing and module-level helpers.
`} />
          <h3>Reading the Diagram</h3>
          <ul>
            <li><strong>State spine</strong>: <code>SignalController</code> holds one <code>PhaseState</code> and calls <code>next(ctx)</code> when the phase expires. It never asks which phase it is in, so a new phase is a new subclass and nothing else changes.</li>
            <li><strong>Single enforcement point</strong>: <code>Intersection.show()</code> is the only code that writes to the <code>SignalHead</code> objects, and it calls <code>violation()</code> first. States describe what they want to show, and the intersection decides whether that picture is allowed.</li>
            <li><strong>Requests as data</strong>: <code>PhaseContext</code> holds the queued emergency axes, the pedestrian flag and the detector counts. Callers only add to it, and phases take from it at their own boundary.</li>
            <li><strong>Seams for testing and growth</strong>: <code>Clock</code> lets the driver step time by hand, <code>TimingPlan</code> swaps the green policy, and <code>SignalListener</code> receives immutable <code>Snapshot</code> values.</li>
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
          <h3>Patterns the Blueprint Uses</h3>
          <p>Each pattern below maps to a class in the code, and none of them is decoration. They are the reason a new phase, a new timing policy or a new monitor can be added without editing the safety code.</p>
          <ul>
            <li><strong>State Pattern (Phase Machine)</strong>:
              <code>PhaseState</code> is the abstract state, and <code>GreenState</code>, <code>YellowState</code>, <code>AllRedState</code>, <code>PedestrianState</code>, <code>EmergencyState</code> and <code>FlashingRedState</code> are the concrete states. Each one answers <code>lights()</code>, <code>durationMs()</code> and <code>next(ctx)</code>, and a state may override <code>onEmergency(axis, ctx)</code> to react to preemption. <code>SignalController</code> stores one <code>state</code> and delegates to it, so the only code that knows the order of the cycle is the states themselves.
            </li>
            <li><strong>Strategy Pattern (Timing Plan)</strong>:
              <code>TimingPlan</code> has one method, <code>greenMs(axis, waiting)</code>, with <code>FixedTimePlan</code> and <code>ActuatedPlan</code> as interchangeable policies. <code>PhaseContext.green()</code> calls the plan whenever a green is created, so changing the policy never touches a clearance interval.
            </li>
            <li><strong>Observer Pattern (Phase Notifications)</strong>:
              <code>SignalController</code> keeps a list of <code>SignalListener</code> objects and calls <code>phaseChanged(atMs, snapshot)</code> after every phase change. <code>ConsoleLogger</code> is the demo listener, and a monitoring uplink or a pedestrian display would be others.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/dependencyinversion" className="content-internal-link">Dependency Inversion Principle (DIP)</Link> (Clock)</strong>:
              The controller depends on the <code>Clock</code> interface rather than the system time. The driver passes a <code>ManualClock</code> and advances it one second at a time, which makes every run reproducible and removes the need to sleep.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/interfacesegregation" className="content-internal-link">Interface Segregation Principle (ISP)</Link> (Narrow Contracts)</strong>:
              Each collaborator sees only the one method it needs. <code>Clock</code> exposes only <code>nowMs</code>, <code>TimingPlan</code> exposes only <code>greenMs</code>, and <code>SignalListener</code> receives only <code>phaseChanged</code> with an immutable <code>Snapshot</code> instead of the mutable <code>Intersection</code>. A monitoring uplink therefore cannot change a lamp, and a new timing plan never has to implement anything unrelated to timing.
            </li>
            <li><strong>Single Responsibility (Safety Rule)</strong>:
              <code>Intersection</code> alone knows which approaches conflict and which pictures are legal. States do not validate themselves, and the controller does not know the rule, so a mistake in a phase can only produce a rejected picture and never a conflicting green.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Fixed-Time Cycle and Vehicle-Actuated Timing",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Baseline: the fixed-time cycle</h3>
          <p>
            The reference plan repeats one loop forever. One axis gets its green, then a 4 second yellow, then a 2 second all-red clearance, and then the other axis takes its turn. With a 30 second green per axis the cycle length is <code>2 × (30 + 4 + 2) = 72</code> seconds. Twelve of those seconds (<code>2 × (4 + 2)</code>, about 16.7 percent) are lost to clearance, and each axis is green for <code>30 / 72</code>, about 41.7 percent of the time.
          </p>
          <ol>
            <li>Show the green for one axis and hold it for its green time (30 seconds in the demo).</li>
            <li>Show yellow on that axis for 4 seconds so drivers can stop or clear the box.</li>
            <li>Show red on every approach for 2 seconds so the last vehicle clears before the crossing traffic starts.</li>
            <li>Repeat for the other axis.</li>
          </ol>
          <p>
            An approach waits at most one cycle minus its own green, which is 72 minus 30, or 42 seconds. A pedestrian request adds a 12 second walk phase to the cycle that serves it, so that cycle is 84 seconds. In the demo run a button is pressed at second 8, the north-south green still has 24 seconds left, and the walk starts at second 38 after the 4 second yellow and the 2 second clearance. The worst-case wait for a pedestrian is about 36 seconds, a full green plus the yellow and the clearance.
          </p>
          <p>
            The weakness is wasted green. At three in the morning a lone car on the north approach can still wait up to 42 seconds on red while the east and west greens run for nobody.
          </p>
          <h3>Optimization: vehicle actuation (the aha moment)</h3>
          <p>
            An actuated controller replaces the single green number with three. A minimum green gives a stopped driver time to start moving, an extension keeps the green alive while detectors still see vehicles arriving, and a maximum green caps the phase so the cross street cannot be starved. A phase with no demand is shortened to its minimum or skipped. The aha is that yellow and all-red stay constants, so only the green length varies. The safety argument does not depend on the timing plan at all, which is why <code>TimingPlan</code> can be swapped freely.
          </p>
          <p>
            The blueprint's <code>ActuatedPlan</code> is the simplified form. When a green starts it reads the larger queue of the axis's two approaches, because both approaches discharge together, and it returns <code>min(max, min + perVehicle × queue)</code>. With a 10 second minimum, 2 seconds per vehicle and a 40 second maximum, six vehicles on the east approach and four on the west give a 22 second green while the empty north-south axis gets only its 10 second minimum. The cycle drops from 72 seconds to <code>(10 + 6) + (22 + 6) = 44</code> seconds, and fifteen or more waiting vehicles reach the 40 second cap. It does not re-read detectors during the green and it does not skip an empty axis outright, because a real skip decision has to be made before the yellow starts, otherwise the clearance is paid for no benefit.
          </p>
          <h3>Trade-offs</h3>
          <ul>
            <li><strong>Detector faults</strong>: A detector stuck on pins the green at its maximum every cycle, and one stuck off reduces its approach to the minimum green. Production controllers detect both and fall back to the fixed plan.</li>
            <li><strong>Starvation</strong>: The maximum green bounds the wait. With the blueprint numbers a side street waits no more than 46 seconds (a 40 second maximum green plus clearance), plus any pedestrian or emergency phase in between.</li>
            <li><strong>Coordination</strong>: Green waves along a road assume neighbouring signals share one fixed cycle. Free-running actuation breaks that assumption unless it is anchored to a background cycle.</li>
            <li><strong>Testing cost</strong>: A fixed plan is reproducible from the clock alone, while an actuated plan needs simulated detector traffic to exercise it.</li>
          </ul>
          <h3>Complexity</h3>
          <p>
            Every tick is constant time. The safety check compares the 6 pairs of 4 approaches and scans 4 lights for the walk rule, and a request is one flag write, one deque append bounded by the two axes, or one counter increment.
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
          <h3>1. Normal Tick and Phase Change</h3>
          <p>Every phase change in the system, including the ones caused by requests, goes through this one path.</p>
          <ol>
            <li>The timer calls <code>tick()</code>, which takes the controller lock. The driver advances the manual clock by one second and then calls it.</li>
            <li>If an emergency request is queued, the current state is asked <code>onEmergency(axis, ctx)</code>. Most states answer with themselves (see flow 3).</li>
            <li>If the clock has reached <code>phaseEndsAtMs</code>, the controller asks the current state for <code>next(ctx)</code>. A green returns the yellow for its axis, a yellow returns the all-red, and the all-red picks an emergency, then a pedestrian walk, then the green of the other axis.</li>
            <li><code>enter(next)</code> hands the new picture to <code>Intersection.show(lights, walk)</code>. <code>violation()</code> runs first and, when it passes, the four heads and the walk lamp are written.</li>
            <li>The controller stores the new state, sets <code>phaseEndsAtMs</code> to the current time plus the state's duration, builds a <code>Snapshot</code> and calls <code>phaseChanged</code> on every listener.</li>
            <li>Failure path: when <code>violation()</code> reports a conflict, <code>show()</code> throws before any head changes. <code>enter()</code> catches it, swaps the candidate for <code>FlashingRedState</code> with a &ldquo;conflict monitor&rdquo; reason, and applies that instead.</li>
            <li>Failure path: a late tick cannot shorten a phase, because the end time is measured from the moment the phase was entered. It can only stretch a phase by the lateness.</li>
          </ol>

          <h3>2. Pedestrian Request</h3>
          <p>A button press is data, not an action. It waits in the context until the controller reaches a boundary where every vehicle approach is already red.</p>
          <ol>
            <li>A button thread calls <code>requestPedestrian()</code>. The method takes the lock, sets <code>pedestrianWaiting</code> and returns. No lamp changes.</li>
            <li>Further presses while the flag is set change nothing, so three simultaneous presses become one request.</li>
            <li>When <code>AllRedState.next</code> runs, it checks for an emergency first. Otherwise <code>takePedestrian()</code> returns true, clears the flag, and the state returns <code>PedestrianState</code> for the axis that was due next.</li>
            <li><code>PedestrianState</code> shows every vehicle approach red with the walk lamp on for 12 seconds. Its <code>next</code> returns the green for the axis that was due, so the walk delays the cycle by 12 seconds and does not reorder it.</li>
            <li>In the demo the press at second 8 is served at second 38, and the east-west green starts at second 50 instead of second 38.</li>
            <li>Failure path: a press during the walk sets the flag again and is served at the next all-red. A press during a fault stays queued and is served after the reset. An emergency queued at the same boundary goes first and leaves the pedestrian flag untouched.</li>
          </ol>

          <h3>3. Emergency Preemption</h3>
          <p>The request is queued by the caller, and the state machine decides how to react at its next tick. The reaction depends on what the lamps are showing right now.</p>
          <ol>
            <li>A preemption receiver calls <code>requestEmergency(from)</code>. The controller records the axis of that approach at the end of a queue unless it is already there, so ambulances from north and south become one request.</li>
            <li>On the next tick the current state's <code>onEmergency</code> decides:
              <ol type="a">
                <li>A green on the same axis returns <code>EmergencyState</code> for that axis and removes the request. The lamps do not change and the green is held for 10 seconds from now.</li>
                <li>A green on the conflicting axis returns the yellow for its own axis, so the green ends at once even if it had time left. The request stays queued.</li>
                <li>A yellow, an all-red, a pedestrian walk or an emergency hold on the other axis ignores the request and finishes its interval.</li>
              </ol>
            </li>
            <li>When <code>AllRedState.next</code> or <code>PedestrianState.next</code> runs, a queued emergency is taken before anything else and the state returns <code>EmergencyState</code> for that axis.</li>
            <li>After the 10 second hold, <code>EmergencyState.next</code> returns the yellow for that axis, then the all-red, and the normal cycle resumes with the other axis.</li>
            <li>In the demo the ambulances report at second 60 while east-west is green. The yellow starts at 61, the all-red at 65, the north-south emergency green at 67, its yellow at 77, its all-red at 81 and the east-west green at 83. The ambulance waited 7 seconds: one tick, a 4 second yellow and a 2 second clearance.</li>
            <li>Failure path: the slowest case is an emergency hold on the other axis, which costs <code>10 + 4 + 2 = 16</code> seconds. A fault during preemption goes to flashing red like any other fault.</li>
          </ol>

          <h3>4. Fault and Recovery</h3>
          <p>A fault is the one request that is applied immediately, because flashing red gives nobody right of way and so cannot conflict with whatever was showing.</p>
          <ol>
            <li>A monitoring thread calls <code>reportFault(reason)</code>. Under the lock the controller enters <code>FlashingRedState</code>. All four heads flash red, the walk lamp goes off, and the phase lasts forever, so later ticks change nothing.</li>
            <li>Pedestrian, emergency and detector requests keep queueing while the fault lasts.</li>
            <li>A technician calls <code>reset()</code>. It does nothing unless the controller is flashing, and then it enters <code>AllRedState</code> as if the east-west axis had just cleared, so north-south is next after 2 seconds of all-red unless a queued emergency or pedestrian goes first.</li>
            <li>In the demo the fault at second 100 flashes every head, the reset at second 105 shows all-red, and north-south turns green at second 107.</li>
          </ol>

          <h3>5. Sizing a Green from Detector Counts</h3>
          <p>With the actuated plan the length of a green is decided when it starts, from the queue the detectors saw.</p>
          <ol>
            <li>A detector thread calls <code>vehicleDetected(from)</code>, which increments a per-approach counter in the context under the lock.</li>
            <li>When <code>PhaseContext.green(axis)</code> runs, it takes the larger of the two counters on that axis, resets both, and asks the <code>TimingPlan</code> for a green length.</li>
            <li>The blueprint assumes the green it sizes serves the queue it saw. Vehicles that arrive during the green are counted for the next one.</li>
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
          <h3>Shared State and Who Touches It</h3>
          <p>
            Five kinds of caller share one controller. The timer thread calls <code>tick()</code>, detector threads call <code>vehicleDetected</code>, button handlers call <code>requestPedestrian</code>, a preemption receiver calls <code>requestEmergency</code>, and a monitoring thread calls <code>reportFault</code>, <code>reset</code> and <code>snapshot</code>. They all reach the same mutable state: the current <code>state</code> and <code>phaseEndsAtMs</code>, the four <code>SignalHead</code> objects and the walk lamp inside <code>Intersection</code>, and the pending requests and detector counts inside <code>PhaseContext</code>.
          </p>
          <h3>The Races This Prevents</h3>
          <ul>
            <li><strong>Lost pedestrian press</strong>: <code>takePedestrian()</code> reads the flag and then clears it. If the timer thread reads false, a button thread sets the flag, and the timer thread then writes false, the press is erased. The pedestrian waits a whole extra cycle or gives up and crosses against the lamp.</li>
            <li><strong>Double transition</strong>: Two threads that both see the all-red as expired each call <code>next(ctx)</code> on it. The first takes the pedestrian flag and returns the walk phase, and the second finds the flag gone and returns a green. The green is stored last, so the walk lasts zero seconds, and if the stores interleave the green can inherit the walk phase's 12 second end time.</li>
            <li><strong>Torn picture</strong>: <code>Intersection.show()</code> writes four heads and then the walk lamp one after another. A display thread that reads during the change from walk to green can see the north head already green while the walk lamp is still on. No state ever asked for that picture, and <code>violation()</code> would reject it.</li>
            <li><strong>Caller-applied preemption</strong>: If the emergency thread changed the lamps itself while the timer thread entered the next phase, two writers would race for <code>state</code> and the later write could land without the clearance interval between the two pictures.</li>
          </ul>
          <h3>The Guard and Where It Sits</h3>
          <p>
            In Java every entry point of <code>SignalController</code> is a <code>synchronized</code> method (<code>start</code>, <code>tick</code>, <code>requestPedestrian</code>, <code>requestEmergency</code>, <code>vehicleDetected</code>, <code>reportFault</code>, <code>reset</code>, <code>snapshot</code> and <code>addListener</code>), so one monitor serializes all of them. <code>PhaseContext</code>, <code>Intersection</code> and <code>SignalHead</code> carry no locks of their own because nothing outside the controller reaches them. Python wraps the same entry points in <code>with self._lock</code> using a <code>threading.RLock</code>. TypeScript has no lock at all, because Node runs each call to completion on one thread and no method awaits, so one call can never be interleaved with another. If a method ever became asynchronous, that guarantee would end and a queue or a lock would be needed.
          </p>
          <p>
            The second half of the guard is a rule about what callers may do. The request methods only record a fact and return, and only <code>tick()</code> changes the lamps. That keeps every lock hold short, gives the lamps exactly one writer, and means a request can never put the intersection into a state the phase machine did not choose. A single coarse lock is the right size here. There are four approaches and a handful of events per second, so contention is negligible and the invariant is easy to argue.
          </p>
          <p>
            The cost is that the lock is held while listeners run, so a slow <code>SignalListener</code> delays every request and the next tick. A production controller hands snapshots to a queue that another thread drains.
          </p>
          <h3>What the Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Timer health</strong>: If the timer thread stalls, the lamps stay in whatever phase they were in and nothing notices. A production cabinet has a hardware watchdog that forces flashing red when ticks stop.</li>
            <li><strong>Clock source</strong>: A <code>Clock</code> backed by wall time can jump, and a forward jump would end a yellow early. Production uses a monotonic clock, and the blueprint's manual clock only moves when the driver moves it.</li>
            <li><strong>Software is the only checker</strong>: A stuck relay, a miswired head or a lamp driver bug is invisible to <code>violation()</code>. Real cabinets add an independent conflict monitor that watches the actual field outputs and trips to flashing red by itself.</li>
            <li><strong>One writer per intersection</strong>: Two processes driving the same heads would each be safe alone and unsafe together. Production relies on a hardware interlock or on leader election so only one controller is live.</li>
            <li><strong>Who may preempt</strong>: Anyone who can call <code>requestEmergency</code> can take the intersection, and repeated requests can starve the cross street. Production authenticates the receiver and limits how often one axis may preempt.</li>
          </ul>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>
            Start eight threads that loop over <code>requestPedestrian</code>, <code>requestEmergency</code> and <code>vehicleDetected</code>, one thread that advances the manual clock and calls <code>tick()</code>, and a checker thread that loops on <code>snapshot()</code> and fails if <code>Intersection.violation()</code> returns anything. Walk phases happen often under that load. Remove <code>synchronized</code> from <code>snapshot()</code> and the checker eventually catches the north head green with the walk lamp still on. For the lost press, press the button exactly once, run one full cycle and count walk phases through a listener. The count must be one, and with <code>synchronized</code> removed from <code>requestPedestrian()</code> and <code>tick()</code> repeated runs eventually report zero.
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
          <h3>Runnable Reference Designs</h3>
          <p>The three blueprints implement the same classes and run the same scenario against a manual clock, so the output is identical in Java, TypeScript and Python and no run sleeps. The driver runs the fixed-time plan with three simultaneous pedestrian presses, ambulances from the north and south, a fault and a reset, then runs the actuated plan with queued vehicles, and finally asserts that no snapshot ever showed a conflicting green. Java and Python make the concurrent calls from real threads. TypeScript makes them as consecutive calls, since the event loop has no threads to race.</p>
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
          <h3>Where This Design Shows Up Again</h3>
          <p>The traffic signal controller is a timer-driven state machine whose callers must never be allowed to break an invariant. The same shape recurs wherever a controller drives a physical or protected resource from queued requests.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/03-elevator-system" className="content-internal-link">Elevator System</Link> is the closest infrastructure sibling, because requests are recorded by <code>addRequest</code> and the controller moves the cars one <code>step()</code> at a time, the same record-then-apply split used here at phase boundaries.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/07-vending-machine" className="content-internal-link">Vending Machine</Link> uses <code>IdleState</code>, <code>HasMoneyState</code>, <code>DispensingState</code> and <code>OutOfStockState</code> behind one <code>State</code> interface, which is the same State pattern driven by user actions such as <code>insertCoin</code> and <code>dispense</code> instead of by a clock.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/38-circuit-breaker" className="content-internal-link">Circuit Breaker</Link> has state objects that choose the next state, including an open state that waits out a timer before it probes again.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/35-smart-home-system" className="content-internal-link">Smart Home System</Link> guards each device with a <code>ReentrantLock</code> and reports changes to <code>DeviceObserver</code> objects, like the listeners that receive a <code>Snapshot</code> here.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> gives each phase its own lights, duration and next phase through <code>PhaseState</code> and its six subclasses.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> lets <code>TimingPlan</code> swap the fixed-time and actuated green policies without touching the clearance logic.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> sends a <code>Snapshot</code> to every <code>SignalListener</code> after each phase change.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link> explains how to keep exactly one live writer when two controllers could drive the same intersection.</li>
            <li><Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">Observability &amp; Distributed Tracing</Link> covers the health signals a remote monitoring heartbeat would publish for a fleet of controllers.</li>
          </ul>
        </div>
      ),
    },
  ],
};
