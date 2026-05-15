export const title = "Bridge Pattern";
export const summary = "| | |";
export const content = `# Bridge Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low — for decoupling abstraction from implementation; rarely standalone in LLD |
| **Appears in** | Device remotes, cross-platform rendering, message delivery (abstract msg type + concrete platform), payment abstraction |

## What Problem It Solves

When you have TWO orthogonal dimensions of variation. Example: different \`Remote\` types (Basic, Advanced) and different \`Device\` types (TV, Radio, Projector). Without Bridge, you'd create classes like \`BasicTVRemote\`, \`AdvancedTVRemote\`, \`BasicRadioRemote\`, \`AdvancedRadioRemote\` — combinatorial explosion. Bridge separates abstraction (remote) from implementation (device).

## The Pattern

<!-- @tabs -->
// @java
// --- Implementation interface ---
interface Device {
    void powerOn();
    void powerOff();
    void setVolume(int percent);
}

// --- Concrete implementations ---
class TV implements Device {
    public void powerOn() { System.out.println("  [TV] Powered on"); }
    public void powerOff() { System.out.println("  [TV] Powered off"); }
    public void setVolume(int percent) { System.out.println("  [TV] Volume set to " + percent); }
}

class Radio implements Device {
    public void powerOn() { System.out.println("  [Radio] Powered on"); }
    public void powerOff() { System.out.println("  [Radio] Powered off"); }
    public void setVolume(int percent) { System.out.println("  [Radio] Volume set to " + percent); }
}

// --- Abstraction (uses Device via bridge) ---
abstract class Remote {
    protected Device device;
    public Remote(Device device) { this.device = device; }
    abstract void togglePower();
    abstract void volumeUp();
    abstract void volumeDown();
}

class BasicRemote extends Remote {
    private boolean isOn = false;
    private int volume = 50;

    public BasicRemote(Device device) { super(device); }

    void togglePower() {
        if (isOn) { device.powerOff(); isOn = false; }
        else { device.powerOn(); isOn = true; }
    }

    void volumeUp() { device.setVolume(++volume); }
    void volumeDown() { device.setVolume(--volume); }
}

class AdvancedRemote extends Remote {
    private boolean isOn = false;
    private int volume = 50;

    public AdvancedRemote(Device device) { super(device); }

    void togglePower() { isOn = !isOn; System.out.println(isOn ? "  [Remote] On" : "  [Remote] Off"); }
    void volumeUp() { device.setVolume(++volume); }
    void volumeDown() { device.setVolume(--volume); }
    void mute() { device.setVolume(0); volume = 0; }
}

public class Main {
    public static void main(String[] args) {
        // Abstraction (Remote) decoupled from Implementation (Device)
        Remote basicTV = new BasicRemote(new TV());
        Remote advancedRadio = new AdvancedRemote(new Radio());

        basicTV.togglePower();     // TV powered on
        basicTV.volumeUp();        // TV volume 51

        advancedRadio.togglePower();
        advancedRadio.volumeUp();  // Radio volume 51
    }
}
// @python
from abc import ABC, abstractmethod

class Device(ABC):
    @abstractmethod
    def power_on(self): pass
    @abstractmethod
    def power_off(self): pass

class TV(Device):
    def power_on(self): print("  [TV] On")
    def power_off(self): print("  [TV] Off")

class Radio(Device):
    def power_on(self): print("  [Radio] On")
    def power_off(self): print("  [Radio] Off")

class Remote(ABC):
    def __init__(self, device: Device): self.device = device
    @abstractmethod
    def toggle_power(self): pass

class BasicRemote(Remote):
    def __init__(self, device: Device):
        super().__init__(device)
        self.is_on = False
    def toggle_power(self):
        if self.is_on: self.device.power_off()
        else: self.device.power_on()
        self.is_on = not self.is_on

if __name__ == "__main__":
    BasicRemote(TV()).toggle_power()
    BasicRemote(Radio()).toggle_power()
// @c++
#include <iostream>

class Device {
public:
    virtual void powerOn() = 0;
    virtual ~Device() = default;
};

class TV : public Device { public: void powerOn() override { std::cout << "  TV On\n"; } };
class Radio : public Device { public: void powerOn() override { std::cout << "  Radio On\n"; } };

class Remote {
protected:
    Device* device;
public:
    Remote(Device* d) : device(d) {}
    virtual void power() { device->powerOn(); }
    virtual ~Remote() = default;
};

int main() {
    TV tv;
    Radio radio;
    Remote tvRemote(&tv);
    Remote radioRemote(&radio);
    tvRemote.power();
    radioRemote.power();
    return 0;
}
<!-- @endtabs -->

## Bridge vs Adapter

| | Bridge | Adapter |
|---|---|---|
| **Purpose** | Decouple abstraction from implementation | Make incompatible interfaces work together |
| **When** | Designed upfront to allow variation on both sides | Used to integrate existing/legacy code |
| **Structure** | Abstraction HAS-A implementation | Client expects Target, Adapter wraps Adaptee |

## 3-Minute Revision Card

- Bridge = decouple abstraction from implementation so both can vary independently
- When you have 2+ dimensions of variation (remote types × device types)
- Prevents class explosion: N remotes × M devices = N+M classes instead of N×M
- Not commonly standalone in LLD, but appears combined with other patterns`;
