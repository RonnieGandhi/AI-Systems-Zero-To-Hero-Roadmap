import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Smart Home System";
export const summary = "Design a smart home controller utilizing the Command Pattern for executable remote commands, the Composite Pattern for scene macro configurations, thread-safe device states, and Observer-based state logs.";
export const category = "IoT";
export const difficulty = 3;
export const keyFocus = "Command & Composite Patterns, State Synchronization, Observer Registry, Bounded History Logs";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

interface DeviceObserver {
    void onDeviceStateChanged(String deviceName, String newState);
}

interface SmartDevice {
    String getName();
    String getStatus();
}

class SmartLight implements SmartDevice {
    private final String name;
    private boolean isOn = false;
    private int brightness = 100;
    private final ReentrantLock lock = new ReentrantLock();
    private final List<DeviceObserver> observers = new CopyOnWriteArrayList<>();

    public SmartLight(String name) { this.name = name; }
    public void addObserver(DeviceObserver obs) { observers.add(obs); }

    public void turnOn() {
        lock.lock();
        try {
            this.isOn = true;
            notifyObservers();
        } finally {
            lock.unlock();
        }
    }

    public void turnOff() {
        lock.lock();
        try {
            this.isOn = false;
            notifyObservers();
        } finally {
            lock.unlock();
        }
    }

    public void setBrightness(int level) {
        lock.lock();
        try {
            this.brightness = Math.max(0, Math.min(100, level));
            notifyObservers();
        } finally {
            lock.unlock();
        }
    }

    public boolean isOn() { return isOn; }
    public int getBrightness() { return brightness; }

    private void notifyObservers() {
        String status = getStatus();
        for (DeviceObserver obs : observers) obs.onDeviceStateChanged(name, status);
    }

    @Override public String getName() { return name; }
    @Override public String getStatus() { return "Light is " + (isOn ? "ON" : "OFF") + ", Brightness: " + brightness + "%"; }
}

class SmartLock implements SmartDevice {
    private final String name;
    private boolean isLocked = true;
    private final ReentrantLock lock = new ReentrantLock();
    private final List<DeviceObserver> observers = new CopyOnWriteArrayList<>();

    public SmartLock(String name) { this.name = name; }
    public void addObserver(DeviceObserver obs) { observers.add(obs); }

    public void lock() {
        lock.lock();
        try {
            this.isLocked = true;
            notifyObservers();
        } finally {
            lock.unlock();
        }
    }

    public void unlock() {
        lock.lock();
        try {
            this.isLocked = false;
            notifyObservers();
        } finally {
            lock.unlock();
        }
    }

    public boolean isLocked() { return isLocked; }

    private void notifyObservers() {
        String status = getStatus();
        for (DeviceObserver obs : observers) obs.onDeviceStateChanged(name, status);
    }

    @Override public String getName() { return name; }
    @Override public String getStatus() { return "Lock is " + (isLocked ? "LOCKED" : "UNLOCKED"); }
}

interface Command {
    void execute();
    void undo();
}

class LightOnCommand implements Command {
    private final SmartLight light;
    private boolean wasOn;
    private int prevBrightness;

    public LightOnCommand(SmartLight light) { this.light = light; }

    @Override
    public void execute() {
        wasOn = light.isOn();
        prevBrightness = light.getBrightness();
        light.turnOn();
    }

    @Override
    public void undo() {
        if (!wasOn) light.turnOff();
        light.setBrightness(prevBrightness);
    }
}

class LightOffCommand implements Command {
    private final SmartLight light;
    private boolean wasOn;

    public LightOffCommand(SmartLight light) { this.light = light; }

    @Override
    public void execute() {
        wasOn = light.isOn();
        light.turnOff();
    }

    @Override
    public void undo() {
        if (wasOn) light.turnOn();
    }
}

class LockCommand implements Command {
    private final SmartLock smartLock;
    private boolean wasLocked;

    public LockCommand(SmartLock smartLock) { this.smartLock = smartLock; }

    @Override
    public void execute() {
        wasLocked = smartLock.isLocked();
        smartLock.lock();
    }

    @Override
    public void undo() {
        if (!wasLocked) smartLock.unlock();
    }
}

class UnlockCommand implements Command {
    private final SmartLock smartLock;
    private boolean wasLocked;

    public UnlockCommand(SmartLock smartLock) { this.smartLock = smartLock; }

    @Override
    public void execute() {
        wasLocked = smartLock.isLocked();
        smartLock.unlock();
    }

    @Override
    public void undo() {
        if (wasLocked) smartLock.lock();
    }
}

class MacroCommand implements Command {
    private final List<Command> commands;

    public MacroCommand(List<Command> commands) {
        this.commands = new ArrayList<>(commands);
    }

    @Override
    public void execute() {
        int done = 0;
        try {
            for (Command cmd : commands) {
                cmd.execute();
                done++;
            }
        } catch (RuntimeException e) {
            // Undo the children that already ran, newest first, then report the failure
            for (int i = done - 1; i >= 0; i--) commands.get(i).undo();
            throw e;
        }
    }

    @Override
    public void undo() {
        for (int i = commands.size() - 1; i >= 0; i--) {
            commands.get(i).undo();
        }
    }
}

class FailingCommand implements Command {
    @Override public void execute() { throw new IllegalStateException("device offline"); }
    @Override public void undo() {}
}

class RemoteControl {
    private final Deque<Command> history = new ArrayDeque<>();
    private final int maxHistorySize = 10;
    private final ReentrantLock historyLock = new ReentrantLock();

    public void executeCommand(Command cmd) {
        // One lock hold covers execute and append, so history order equals execution order
        historyLock.lock();
        try {
            cmd.execute();
            if (history.size() >= maxHistorySize) {
                history.pollFirst();
            }
            history.addLast(cmd);
        } finally {
            historyLock.unlock();
        }
    }

    public void undoLastCommand() {
        historyLock.lock();
        try {
            if (!history.isEmpty()) {
                Command cmd = history.removeLast();
                cmd.undo();
            }
        } finally {
            historyLock.unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Advanced Smart Home System ===");
        DeviceObserver logger = (dev, state) -> System.out.println("[Telemetry] " + dev + " -> " + state);

        SmartLight livingRoomLight = new SmartLight("Living Room Light");
        SmartLock frontDoorLock = new SmartLock("Front Door Lock");

        livingRoomLight.addObserver(logger);
        frontDoorLock.addObserver(logger);

        RemoteControl remote = new RemoteControl();

        System.out.println("\\n--- Execute Single Command ---");
        remote.executeCommand(new LightOnCommand(livingRoomLight));

        System.out.println("\\n--- Execute Scene Macro ---");
        List<Command> goodNightOps = Arrays.asList(
                new LightOffCommand(livingRoomLight),
                new LockCommand(frontDoorLock)
        );
        remote.executeCommand(new MacroCommand(goodNightOps));

        System.out.println("\\n--- Undo Last Scene Macro ---");
        remote.undoLastCommand();

        System.out.println("\\n--- Macro With A Failing Child ---");
        remote.executeCommand(new LightOnCommand(livingRoomLight));
        try {
            remote.executeCommand(new MacroCommand(Arrays.asList(
                    new LightOffCommand(livingRoomLight),
                    new FailingCommand()
            )));
        } catch (IllegalStateException e) {
            System.out.println("Macro failed: " + e.getMessage() + " | " + livingRoomLight.getStatus());
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface DeviceObserver {
  onDeviceStateChanged(deviceName: string, newState: string): void;
}

export interface SmartDevice {
  getName(): string;
  getStatus(): string;
}

export class SmartLight implements SmartDevice {
  private _isOn = false;
  private _brightness = 100;
  private observers: DeviceObserver[] = [];

  constructor(private readonly name: string) {}

  public addObserver(obs: DeviceObserver): void { this.observers.push(obs); }

  public turnOn(): void {
    this._isOn = true;
    this.notifyObservers();
  }

  public turnOff(): void {
    this._isOn = false;
    this.notifyObservers();
  }

  public setBrightness(level: number): void {
    this._brightness = Math.max(0, Math.min(100, level));
    this.notifyObservers();
  }

  public isOn(): boolean { return this._isOn; }
  public getBrightness(): number { return this._brightness; }

  private notifyObservers(): void {
    const status = this.getStatus();
    this.observers.forEach((obs) => obs.onDeviceStateChanged(this.name, status));
  }

  public getName(): string { return this.name; }
  public getStatus(): string {
    return "Light is " + (this._isOn ? "ON" : "OFF") + ", Brightness: " + this._brightness + "%";
  }
}

export class SmartLock implements SmartDevice {
  private _isLocked = true;
  private observers: DeviceObserver[] = [];

  constructor(private readonly name: string) {}

  public addObserver(obs: DeviceObserver): void { this.observers.push(obs); }

  public lock(): void {
    this._isLocked = true;
    this.notifyObservers();
  }

  public unlock(): void {
    this._isLocked = false;
    this.notifyObservers();
  }

  public isLocked(): boolean { return this._isLocked; }

  private notifyObservers(): void {
    const status = this.getStatus();
    this.observers.forEach((obs) => obs.onDeviceStateChanged(this.name, status));
  }

  public getName(): string { return this.name; }
  public getStatus(): string {
    return "Lock is " + (this._isLocked ? "LOCKED" : "UNLOCKED");
  }
}

export interface Command {
  execute(): void;
  undo(): void;
}

export class LightOnCommand implements Command {
  private wasOn = false;
  private prevBrightness = 100;
  constructor(private readonly light: SmartLight) {}

  public execute(): void {
    this.wasOn = this.light.isOn();
    this.prevBrightness = this.light.getBrightness();
    this.light.turnOn();
  }

  public undo(): void {
    if (!this.wasOn) this.light.turnOff();
    this.light.setBrightness(this.prevBrightness);
  }
}

export class LightOffCommand implements Command {
  private wasOn = false;
  constructor(private readonly light: SmartLight) {}

  public execute(): void {
    this.wasOn = this.light.isOn();
    this.light.turnOff();
  }

  public undo(): void {
    if (this.wasOn) this.light.turnOn();
  }
}

export class LockCommand implements Command {
  private wasLocked = true;
  constructor(private readonly smartLock: SmartLock) {}

  public execute(): void {
    this.wasLocked = this.smartLock.isLocked();
    this.smartLock.lock();
  }

  public undo(): void {
    if (!this.wasLocked) this.smartLock.unlock();
  }
}

export class UnlockCommand implements Command {
  private wasLocked = true;
  constructor(private readonly smartLock: SmartLock) {}

  public execute(): void {
    this.wasLocked = this.smartLock.isLocked();
    this.smartLock.unlock();
  }

  public undo(): void {
    if (this.wasLocked) this.smartLock.lock();
  }
}

export class MacroCommand implements Command {
  private commands: Command[];
  constructor(commands: Command[]) {
    this.commands = [...commands];
  }

  public execute(): void {
    let done = 0;
    try {
      for (const cmd of this.commands) {
        cmd.execute();
        done++;
      }
    } catch (e) {
      // Undo the children that already ran, newest first, then report the failure
      for (let i = done - 1; i >= 0; i--) this.commands[i].undo();
      throw e;
    }
  }

  public undo(): void {
    this.commands.slice().reverse().forEach((cmd) => cmd.undo());
  }
}

export class FailingCommand implements Command {
  public execute(): void { throw new Error("device offline"); }
  public undo(): void {}
}

export class RemoteControl {
  private history: Command[] = [];
  private readonly maxHistorySize = 10;

  public executeCommand(cmd: Command): void {
    cmd.execute();
    if (this.history.length >= this.maxHistorySize) {
      this.history.shift();
    }
    this.history.push(cmd);
  }

  public undoLastCommand(): void {
    const cmd = this.history.pop();
    if (cmd) cmd.undo();
  }
}

export function runDriver(): void {
  console.log("=== TS Smart Home Simulation ===");
  const logger: DeviceObserver = {
    onDeviceStateChanged: (dev, status) => console.log("[Telemetry] " + dev + " -> " + status)
  };

  const light = new SmartLight("Bedroom Light");
  const smartLock = new SmartLock("Bedroom Door Lock");

  light.addObserver(logger);
  smartLock.addObserver(logger);

  const remote = new RemoteControl();
  remote.executeCommand(new LightOnCommand(light));
  remote.executeCommand(new LockCommand(smartLock));
  remote.undoLastCommand();

  remote.executeCommand(new LightOnCommand(light));
  try {
    remote.executeCommand(new MacroCommand([new LightOffCommand(light), new FailingCommand()]));
  } catch (e) {
    console.log("Macro failed: " + (e as Error).message + " | " + light.getStatus());
  }
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from threading import Lock

class DeviceObserver:
    def on_device_state_changed(self, device_name: str, new_state: str): pass

class SmartDevice:
    def get_name(self) -> str: pass
    def get_status(self) -> str: pass

class SmartLight(SmartDevice):
    def __init__(self, name: str):
        self.name = name
        self._is_on = False
        self._brightness = 100
        self.observers = []
        self._lock = Lock()

    def add_observer(self, obs: DeviceObserver):
        self.observers.append(obs)

    def turn_on(self):
        with self._lock:
            self._is_on = True
            self._notify_observers()

    def turn_off(self):
        with self._lock:
            self._is_on = False
            self._notify_observers()

    def set_brightness(self, level: int):
        with self._lock:
            self._brightness = max(0, min(100, level))
            self._notify_observers()

    def is_on(self) -> bool: return self._is_on
    def get_brightness(self) -> int: return self._brightness

    def _notify_observers(self):
        status = self.get_status()
        for obs in self.observers:
            if hasattr(obs, 'on_device_state_changed'):
                obs.on_device_state_changed(self.name, status)
            elif callable(obs):
                obs(self.name, status)

    def get_name(self) -> str: return self.name
    def get_status(self) -> str:
        return f"Light is {'ON' if self._is_on else 'OFF'}, Brightness: {self._brightness}%"

class SmartLock(SmartDevice):
    def __init__(self, name: str):
        self.name = name
        self._is_locked = True
        self.observers = []
        self._lock = Lock()

    def add_observer(self, obs: DeviceObserver):
        self.observers.append(obs)

    def lock(self):
        with self._lock:
            self._is_locked = True
            self._notify_observers()

    def unlock(self):
        with self._lock:
            self._is_locked = False
            self._notify_observers()

    def is_locked(self) -> bool: return self._is_locked

    def _notify_observers(self):
        status = self.get_status()
        for obs in self.observers:
            if hasattr(obs, 'on_device_state_changed'):
                obs.on_device_state_changed(self.name, status)
            elif callable(obs):
                obs(self.name, status)

    def get_name(self) -> str: return self.name
    def get_status(self) -> str:
        return f"Lock is {'LOCKED' if self._is_locked else 'UNLOCKED'}"

class Command:
    def execute(self): pass
    def undo(self): pass

class LightOnCommand(Command):
    def __init__(self, light: SmartLight):
        self.light = light
        self.was_on = False
        self.prev_brightness = 100

    def execute(self):
        self.was_on = self.light.is_on()
        self.prev_brightness = self.light.get_brightness()
        self.light.turn_on()

    def undo(self):
        if not self.was_on:
            self.light.turn_off()
        self.light.set_brightness(self.prev_brightness)

class LightOffCommand(Command):
    def __init__(self, light: SmartLight):
        self.light = light
        self.was_on = False

    def execute(self):
        self.was_on = self.light.is_on()
        self.light.turn_off()

    def undo(self):
        if self.was_on:
            self.light.turn_on()

class LockCommand(Command):
    def __init__(self, smart_lock: SmartLock):
        self.smart_lock = smart_lock
        self.was_locked = True

    def execute(self):
        self.was_locked = self.smart_lock.is_locked()
        self.smart_lock.lock()

    def undo(self):
        if not self.was_locked:
            self.smart_lock.unlock()

class UnlockCommand(Command):
    def __init__(self, smart_lock: SmartLock):
        self.smart_lock = smart_lock
        self.was_locked = True

    def execute(self):
        self.was_locked = self.smart_lock.is_locked()
        self.smart_lock.unlock()

    def undo(self):
        if self.was_locked:
            self.smart_lock.lock()

class MacroCommand(Command):
    def __init__(self, commands: list):
        self.commands = list(commands)

    def execute(self):
        done = []
        try:
            for cmd in self.commands:
                cmd.execute()
                done.append(cmd)
        except Exception:
            # Undo the children that already ran, newest first, then report the failure
            for cmd in reversed(done):
                cmd.undo()
            raise

    def undo(self):
        for cmd in reversed(self.commands):
            cmd.undo()

class FailingCommand(Command):
    def execute(self):
        raise RuntimeError("device offline")

    def undo(self):
        pass

class RemoteControl:
    def __init__(self):
        self.history = []
        self.max_history_size = 10
        self._lock = Lock()

    def execute_command(self, cmd: Command):
        # One lock hold covers execute and append, so history order equals execution order
        with self._lock:
            cmd.execute()
            if len(self.history) >= self.max_history_size:
                self.history.pop(0)
            self.history.append(cmd)

    def undo_last_command(self):
        with self._lock:
            if self.history:
                cmd = self.history.pop()
                cmd.undo()
if __name__ == "__main__":
    print("=== Advanced Smart Home System ===")
    def logger(dev, state):
        print(f"[Telemetry] {dev} -> {state}")

    living_room_light = SmartLight("Living Room Light")
    front_door_lock = SmartLock("Front Door Lock")

    living_room_light.add_observer(logger)
    front_door_lock.add_observer(logger)

    remote = RemoteControl()

    print("\\n--- Execute Single Command ---")
    remote.execute_command(LightOnCommand(living_room_light))

    print("\\n--- Execute Scene Macro ---")
    good_night_ops = [
        LightOffCommand(living_room_light),
        LockCommand(front_door_lock)
    ]
    remote.execute_command(MacroCommand(good_night_ops))

    print("\\n--- Undo Last Scene Macro ---")
    remote.undo_last_command()

    print("\\n--- Macro With A Failing Child ---")
    remote.execute_command(LightOnCommand(living_room_light))
    try:
        remote.execute_command(MacroCommand([LightOffCommand(living_room_light), FailingCommand()]))
    except RuntimeError as e:
        print(f"Macro failed: {e} | {living_room_light.get_status()}")
`;

export const content: ProblemContent = {
  slug: "35-smart-home-system",
  quickCard: {
    kind: "lld",
    entities: [
      "RemoteControl",
      "Command",
      "MacroCommand",
      "LightOnCommand",
      "LockCommand",
      "SmartDevice",
      "SmartLight",
      "DeviceObserver",
    ],
    patterns: [
      { pattern: "Command", where: "Each device action is a `Command` with `execute()` and `undo()`, so `RemoteControl` never touches device logic." },
      { pattern: "Composite", where: "`MacroCommand` is a `Command` holding child commands, so a Good Night scene acts like one action." },
      { pattern: "Observer", where: "`SmartLight` and `SmartLock` push every state change to their `DeviceObserver` list." },
    ],
    keyIdea: "Each command snapshots prior state in `execute()`, such as `wasOn`, `prevBrightness` or `wasLocked`, so `undo()` restores the true before state. A macro undoes children in reverse order and sits in history as one entry, so one undo rolls back the scene.",
    hazard: "Concurrent controls corrupt device state or the undo log. Devices wrap changes in a `ReentrantLock`, and `RemoteControl` guards its bounded `Deque` history with `historyLock`, dropping the oldest entry at the cap.",
    extensions: [
      "Redo: push popped commands onto a second deque and replay them with `execute()`.",
      "Scheduled scenes: fire a `MacroCommand` at a set time, since commands are plain objects.",
      "Add a thermostat device whose command snapshots the previous setpoint.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "You add a thermostat that has a target temperature. What do you add and what stays untouched?",
        answer: "Add a SmartThermostat class that implements SmartDevice and notifies DeviceObserver the same way as SmartLight, plus a SetTemperatureCommand that snapshots the previous setpoint in execute and restores it in undo. RemoteControl, MacroCommand and the history deque stay untouched because they only see the Command interface. The cost is that observer and lock boilerplate is copied again, so a small base class would help.",
        level: "senior",
      },
      {
        question: "How would you add redo, and what is the trap?",
        answer: "Keep a second deque in RemoteControl. undoLastCommand pushes the removed Command onto it, and a new redoLastCommand pops it and calls execute. The trap is that execute re-snapshots wasOn and prevBrightness, which is correct. Another trap is that executeCommand must clear the redo deque, or redo would replay commands from an abandoned timeline. Both deques should use historyLock.",
        level: "senior",
      },
      {
        question: "Two people press the remote for the same light at the same moment. What can go wrong?",
        answer: "Each LightOnCommand reads isOn and getBrightness without the device lock and then calls turnOn. The device calls are locked, but the snapshot is not tied to them. If another command changes the light between the read and the write, undo restores a stale wasOn. Fix it by adding a method on SmartLight that returns a snapshot and applies the change under one lock hold, at the cost of a wider API.",
        level: "senior",
      },
      {
        question: "RemoteControl.executeCommand holds historyLock across execute and the append. What does that buy and what does it cost?",
        answer: "It makes history order equal execution order, because two threads can no longer execute A then B but append B then A, so undo always reverses the true latest command. The cost is that one slow device call blocks every other remote, including undoLastCommand. With real network devices I would move to a per device command queue so ordering holds per device without a global lock.",
        level: "senior",
      },
      {
        question: "A Good Night macro runs a light off and a lock command, and the second one throws. What state is the home in?",
        answer: "MacroCommand.execute counts the children that finished, and on a failure it undoes them in reverse order and rethrows. The light returns to its earlier state and the macro never reaches history. That is all or nothing at the logical level, though observers already saw the light go off and come back. A child that fails halfway through its own change is not undone, so each command should be atomic.",
        level: "staff",
      },
      {
        question: "Devices become real network devices that can fail or be slow. Which seams change?",
        answer: "Device methods like turnOn must become asynchronous with a result, so Command.execute returns a status and undo is only recorded after success. Observer notification inside the device lock is the next problem, since a slow subscriber blocks the lock, so queue events instead. RemoteControl gets a per device command queue so ordering holds per device. Cost is eventual state, which means undo can target a device that is offline.",
        level: "staff",
      },
      {
        question: "How do you test that a scene undo restores the exact previous state?",
        answer: "Use real SmartLight and SmartLock objects with a recording DeviceObserver. Set the light on at brightness 40, run a Good Night MacroCommand, then undoLastCommand and assert the lock state and that the light returns to on at 40. Also test a light that was already off, and a history of 11 commands to check that the oldest is dropped at maxHistorySize. No clock is needed, so tests are deterministic.",
        level: "staff",
      },
    ],
  },
  title: "Smart Home System",
  order: 35,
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
              <li><strong>Executable & Reversible Commands</strong>: Execute commands through a <code>RemoteControl</code> and undo the most recent ones from a bounded history of 10.</li>
              <li><strong>Composite Scene Macros</strong>: Run grouped device operations in order as one command (for example a "Good Night" scene).</li>
              <li><strong>Observer Monitoring Status</strong>: Keep telemetry listeners updated on all device actions.</li>
              <li><strong>Thread Safe Operations State</strong>: Each device guards its own state with a lock, and the remote guards its history with a lock.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No electrical driver code signals</strong>: Bypasses raw IoT Zigbee or Z-Wave hardware register maps.</li>
              <li><strong>No dynamic network connectivity check</strong>: Excludes handling router socket disconnections or wireless drops.</li>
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
          <p>The remote executes commands and keeps a bounded undo history. Concrete commands wrap device actions, and a macro command is itself a command that holds a list of commands, which is the composite that lets a scene behave like a single operation. Devices notify observers on every state change. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Smart Home System  ·  UML Class Diagram
========================================================================================================

                             ┌──────────────────────────────────────────────┐
                             │                RemoteControl                 │
                             ├──────────────────────────────────────────────┤
                             │ - history: Deque<Command>                    │
                             │ - maxHistorySize: int                        │
                             │ - historyLock: ReentrantLock                 │
                             ├──────────────────────────────────────────────┤
                             │ + executeCommand(cmd): void                  │
                             │ + undoLastCommand(): void  «reverse replay»  │
                             └───────────────────────┬──────────────────────┘
                                                     │ queues & replays
                                                     ▼
                                          ┌────────────────────┐
                                          │    «interface»     │
                                          │      Command       │
                                          ├────────────────────┤
                                          │ + execute(): void  │
                                          │ + undo(): void     │
                                          └──────────△─────────┘
                                          implements ┊
                     ┌───────────────────────────────┼───────────────────────────────────┐
                     ┊                               ┊                                   ┊
  ┌──────────────────┴───────────────────┐    ┌──────┴─────────────────┐    ┌────────────┴────────────┐
  │             «composite»              │    │     LightOnCommand     │    │       LockCommand       │
  │             MacroCommand             │    ├────────────────────────┤    ├─────────────────────────┤
  ├──────────────────────────────────────┤    │ - light: SmartLight    │    │ - smartLock: SmartLock  │
  │ - commands: List<Command>            │    │ - wasOn, prevBrightness│    │ - wasLocked: boolean    │
  ├──────────────────────────────────────┤    ├────────────────────────┤    ├─────────────────────────┤
  │ + execute(): void  «forward»         │    │ + execute()/undo()     │    │ + execute()/undo()      │
  │ + undo(): void  «AHA reverse order»  │    └────────────────────────┘    └─────────────────────────┘
  └──────────────────────────────────────┘

  ·· MacroCommand composes child Commands (Composite), and children act on SmartDevices
  ·· LightOffCommand and UnlockCommand follow the same snapshot shape as the two shown

                                        ┌────────────────────────┐
                                        │      «interface»       │
                                        │      SmartDevice       │
                                        ├────────────────────────┤
                                        │ + getName(): String    │
                                        │ + getStatus(): String  │
                                        └───────────△────────────┘
                                         implements ┊
                               ┌────────────────────┴────────────────────┐
                               ┊                                         ┊
              ┌────────────────┴───────────────────┐    ┌────────────────┴───────────────────┐
              │             SmartLight             │    │             SmartLock              │
              ├────────────────────────────────────┤    ├────────────────────────────────────┤
              │ - name: String                     │    │ - name: String                     │
              │ - isOn: boolean                    │    │ - isLocked: boolean                │
              │ - brightness: int                  │    │ - observers: List<DeviceObserver>  │
              │ - observers: List<DeviceObserver>  │    ├────────────────────────────────────┤
              ├────────────────────────────────────┤    │ + lock()/unlock()                  │
              │ + turnOn/turnOff()                 │    └────────────────┬───────────────────┘
              │ + setBrightness(level)             │                     │ notifies
              └────────────────┬───────────────────┘                     │
                               │ notifies                                │
                               └────────────────────┬────────────────────┘
                                                    ▼
                                 ┌──────────────────────────────────────┐
                                 │             «interface»              │
                                 │            DeviceObserver            │
                                 ├──────────────────────────────────────┤
                                 │ + onDeviceStateChanged(name, state)  │
                                 └──────────────────────────────────────┘

  AHA: each command snapshots prior device state on execute(), so undo() restores the exact
  'before' (e.g. previous brightness). A macro undoes its children in REVERSE order.

  Legend:   ◆── owns    ──▶ queues/notifies    △── implements interface
`} />
          <ul>
            <li><strong>Reversible commands</strong>: each <code>Command</code> captures the prior state in <code>execute</code> so <code>undo</code> can restore it exactly.</li>
            <li><strong>Composite scenes</strong>: <code>MacroCommand</code> implements <code>Command</code> and holds other commands, undoing them in reverse order.</li>
            <li><strong>Device telemetry</strong>: <code>SmartLight</code> and <code>SmartLock</code> guard their own state and push updates to every <code>DeviceObserver</code>.</li>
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
            <li><strong>Command Pattern (Device Operations)</strong>:
              <code>RemoteControl</code> only calls <code>execute()</code> and <code>undo()</code> on a <code>Command</code>, so it knows nothing about lights or locks, and the history of executed commands gives undo. Scheduled execution is an extension.
            </li>
            <li><strong>Composite Pattern (Scene Macros)</strong>:
              <code>MacroCommand</code> implements <code>Command</code> and holds a list of commands, so a scene runs and undoes like one command. Because it is itself a command it can also hold other macros.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Reversible Commands & Composite Scene Undo",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The interesting logic here is not device control but reversibility: every action must be undoable, and a whole scene must undo as cleanly as a single tap. Two ideas make that work, state capture and reverse-order composite undo.</p>
          <h3>Capture Before You Change</h3>
          <p>A naive undo would just invert the action, but that loses information. Turning a light off and then undoing should restore its previous brightness, not a default. So each command snapshots the relevant prior state when it executes, for example the old brightness or whether a lock was already locked, and its undo replays that snapshot. The aha moment is that the command, not the device, is the right place to remember history, because only the command knows the exact before-and-after of its own action.</p>
          <h3>Macros Are Commands Too</h3>
          <p>A scene like Good Night is a macro command that holds a list of child commands and implements the same execute and undo interface. Executing runs the children in order. Undoing runs them in strict reverse order, which matters whenever actions interact: if a scene dims then locks, undo must unlock then restore brightness. Because the macro is itself a command, the remote stores it in history as a single entry, so one undo rolls back the entire scene.</p>
          <ol>
            <li>Each command captures prior device state on execute, including whether the light was already on.</li>
            <li>A macro executes its children in forward order and pushes itself to history. If a child throws, the children that already ran are undone in reverse and the macro is not recorded.</li>
            <li>Undo pops the last history entry and calls its undo.</li>
            <li>A macro&rsquo;s undo walks its children backwards so interacting effects unwind safely.</li>
          </ol>
          <p>The history itself is a bounded deque: once it reaches its cap the oldest entry is dropped, which keeps memory flat while preserving a useful recent undo depth.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Scene Presets & Undo Cycle</h3>
          <ol>
            <li>Client triggers the "Good Night" macro scene: <code>remote.executeCommand(goodNightScene)</code>.</li>
            <li>The <code>MacroCommand</code> executes its sub-commands (for example turn off the light and lock the front door) in sequence.</li>
            <li>Each sub-command triggers state adjustments on its corresponding receiver device.</li>
            <li>Devices notify registered observers of telemetry state adjustments.</li>
            <li>The remote pushes the macro onto its history log. If the user invokes <code>undoLastCommand()</code>, pop the macro and undo actions in reverse.</li>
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
          <p>
            Several family members may control devices at once through the remote, a schedule or voice input.
          </p>
          <ul>
            <li><strong>Per-device lock</strong>: In Java, <code>SmartLight</code> and <code>SmartLock</code> each wrap every state change and the observer notification in their own <code>ReentrantLock</code>, so brightness and power never interleave badly. Python uses a <code>Lock</code> per device.</li>
            <li><strong>Guarded history</strong>: <code>RemoteControl</code> keeps a bounded <code>ArrayDeque</code> and takes <code>historyLock</code> around the trim, the push and the pop. <code>executeCommand</code> also holds that lock across <code>execute()</code> and the append, so history order equals execution order. <code>undoLastCommand</code> runs the undo while holding that lock.</li>
            <li><strong>Known limitations</strong>: Commands read a snapshot such as <code>isOn()</code> without the device lock and then act, so two racing commands on one device can snapshot stale state. A macro rolls back its finished children when a later child throws, but devices have already notified observers. The TypeScript blueprint is single-threaded and has no locks.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating reversible commands and composite scene macros in Java, TypeScript, and Python.</p>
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
          <p>A smart home controller is a command-and-composite design with device telemetry, so it connects to other command-driven and tree-structured problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/20-file-system" className="content-internal-link">In-Memory File System</Link> is another composite-tree design where a group behaves like a leaf.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> shares the reversible-command and audit-history mechanics.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> uses the same capture-and-undo move pattern.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> makes each device action executable and reversible.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/composite" className="content-internal-link">Composite</Link> lets a scene macro behave like a single command.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> streams device state changes to telemetry.</li>
          </ul>
        </div>
      ),
    },
  ],
};
