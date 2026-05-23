import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
    private int prevBrightness;

    public LightOnCommand(SmartLight light) { this.light = light; }

    @Override
    public void execute() {
        prevBrightness = light.getBrightness();
        light.turnOn();
    }

    @Override
    public void undo() {
        light.turnOff();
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
        for (Command cmd : commands) cmd.execute();
    }

    @Override
    public void undo() {
        for (int i = commands.size() - 1; i >= 0; i--) {
            commands.get(i).undo();
        }
    }
}

class RemoteControl {
    private final Deque<Command> history = new ArrayDeque<>();
    private final int maxHistorySize = 10;
    private final ReentrantLock historyLock = new ReentrantLock();

    public void executeCommand(Command cmd) {
        cmd.execute();
        historyLock.lock();
        try {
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
  private prevBrightness = 100;
  constructor(private readonly light: SmartLight) {}

  public execute(): void {
    this.prevBrightness = this.light.getBrightness();
    this.light.turnOn();
  }

  public undo(): void {
    this.light.turnOff();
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
    this.commands.forEach((cmd) => cmd.execute());
  }

  public undo(): void {
    this.commands.slice().reverse().forEach((cmd) => cmd.undo());
  }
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
}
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
        self.prev_brightness = 100

    def execute(self):
        self.prev_brightness = self.light.get_brightness()
        self.light.turn_on()

    def undo(self):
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
        for cmd in self.commands:
            cmd.execute()

    def undo(self):
        for cmd in reversed(self.commands):
            cmd.undo()

class RemoteControl:
    def __init__(self):
        self.history = []
        self.max_history_size = 10
        self._lock = Lock()

    def execute_command(self, cmd: Command):
        cmd.execute()
        with self._lock:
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
`;

export const content: ProblemContent = {
  slug: "35-smart-home-system",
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
              <li><strong>Executable & Reversible Commands</strong>: Support executing and undoing operations via slot-to-command registries.</li>
              <li><strong>Composite Scene Macros</strong>: Trigger grouped device operations simultaneously (e.g., a "Good Night" scene).</li>
              <li><strong>Observer Monitoring Status</strong>: Keep telemetry listeners updated on all device actions.</li>
              <li><strong>Thread Safe Operations State</strong>: Synchronize concurrent requests across remote keys, schedules, and observers.</li>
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
          <p>Class relations showing remote slots, scene commands, and observers:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                    RemoteControl                     │
  ├──────────────────────────────────────────────────────┤
  │ - history: Deque<Command>                            │
  │ - maxHistorySize: int                                │
  │ - historyLock: ReentrantLock                         │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── retains ──► (Many) Commands

  ┌──────────────────────────────────────────────────────┐
  │                     MacroCommand                     │
  ├──────────────────────────────────────────────────────┤
  │ - commands: List<Command>                            │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] implements Command
   └──► [has-a] 1 ── composes ──► (Many) Commands

  ┌──────────────────────────────────────────────────────┐
  │                     SmartDevice                      │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [is-a] inherited by: SmartLight, SmartLock
   └──► [has-a] 1 ── notifies ──► (Many) DeviceObservers

  ┌──────────────────────────────────────────────────────┐
  │                      SmartLight                      │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - isOn: boolean                                      │
  │ - brightness: int                                    │
  │ - lock: ReentrantLock                                │
  │ - observers: List<DeviceObserver>                    │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements SmartDevice

  ┌──────────────────────────────────────────────────────┐
  │                      SmartLock                       │
  ├──────────────────────────────────────────────────────┤
  │ - name: String                                       │
  │ - isLocked: boolean                                  │
  │ - lock: ReentrantLock                                │
  │ - observers: List<DeviceObserver>                    │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements SmartDevice

  ┌──────────────────────────────────────────────────────┐
  │                     LockCommand                      │
  ├──────────────────────────────────────────────────────┤
  │ - smartLock: SmartLock                               │
  │ - wasLocked: boolean                                 │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Command

  ┌──────────────────────────────────────────────────────┐
  │                    LightOnCommand                    │
  ├──────────────────────────────────────────────────────┤
  │ - light: SmartLight                                  │
  │ - prevBrightness: int                                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Command

  ┌──────────────────────────────────────────────────────┐
  │                    UnlockCommand                     │
  ├──────────────────────────────────────────────────────┤
  │ - smartLock: SmartLock                               │
  │ - wasLocked: boolean                                 │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Command

  ┌──────────────────────────────────────────────────────┐
  │                   LightOffCommand                    │
  ├──────────────────────────────────────────────────────┤
  │ - light: SmartLight                                  │
  │ - wasOn: boolean                                     │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements Command

  ┌──────────────────────────────────────────────────────┐
  │                       Command                        │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: LightOnCommand, LightOffCommand, LockCommand, UnlockCommand

  ┌──────────────────────────────────────────────────────┐
  │                    DeviceObserver                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

`
          } />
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
              Decouples the RemoteControl sender from individual SmartDevice execution logic, providing easy undo histories and scheduled executions.
            </li>
            <li><strong>Composite Pattern (Scene Macros)</strong>:
              Allows multiple commands to bundle into a single <code>MacroCommand</code> that behaves exactly like a single unit.
            </li>
          </ul>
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
            <li>The <code>MacroCommand</code> executes its sub-commands (e.g. lock front door, dim hall lights) in sequence.</li>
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
            When multiple family members control devices simultaneously via remote, schedules, or voice input:
          </p>
          <ul>
            <li><strong>Synchronized State Locks</strong>: Wrap device state adjustments inside localized lock blocks to prevent parameter corruption.</li>
            <li><strong>Thread-Safe History Stack</strong>: Guard remote command logs inside thread-safe array double queues.</li>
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
          <p>Clean reference designs demonstrating Command patterns in Java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
