import os
import re

patterns_dir = r"c:\Users\Ronnie R Gandhi\Documents\HLD-Prep\web\content\machine-coding\design-patterns"
files = [f for f in os.listdir(patterns_dir) if f.endswith(".ts") and f != "registry.ts"]

print(f"Found {len(files)} files to convert.")

SECOND_EXAMPLES = {
    "abstractfactory": """// ─── EXAMPLE 2: DEVICE PARTS FACTORY (Apple vs Samsung Charger & Screen) ───
interface Charger { void charge(); }
interface Screen { void display(); }

interface DeviceFactory {
    Charger createCharger();
    Screen createScreen();
}

class AppleCharger implements Charger {
    public void charge() { System.out.println("Charging with Lightning cable"); }
}
class AppleScreen implements Screen {
    public void display() { System.out.println("Displaying Retina screen"); }
}
class AppleFactory implements DeviceFactory {
    public Charger createCharger() { return new AppleCharger(); }
    public Screen createScreen() { return new AppleScreen(); }
}

class SamsungCharger implements Charger {
    public void charge() { System.out.println("Fast charging with USB-C"); }
}
class SamsungScreen implements Screen {
    public void display() { System.out.println("Displaying AMOLED screen"); }
}
class SamsungFactory implements DeviceFactory {
    public Charger createCharger() { return new SamsungCharger(); }
    public Screen createScreen() { return new SamsungScreen(); }
}

public class Main {
    public static void main(String[] args) {
        DeviceFactory factory = new AppleFactory();
        Charger charger = factory.createCharger();
        Screen screen = factory.createScreen();
        charger.charge();
        screen.display();
    }
}""",
    "builder": """// ─── EXAMPLE 2: PIZZA ORDERING BUILDER ─────────────────────────────────────
class Pizza {
    private final String size;
    private final boolean cheese;
    private final boolean pepperoni;
    
    private Pizza(Builder builder) {
        this.size = builder.size;
        this.cheese = builder.cheese;
        this.pepperoni = builder.pepperoni;
    }
    
    public String getDescription() {
        return size + " Pizza with" + (cheese ? " Cheese" : "") + (pepperoni ? " Pepperoni" : "");
    }
    
    public static class Builder {
        private final String size;
        private boolean cheese = false;
        private boolean pepperoni = false;
        
        public Builder(String size) { this.size = size; }
        public Builder addCheese() { this.cheese = true; return this; }
        public Builder addPepperoni() { this.pepperoni = true; return this; }
        public Pizza build() { return new Pizza(this); }
    }
}

public class Main {
    public static void main(String[] args) {
        Pizza pizza = new Pizza.Builder("Large")
            .addCheese()
            .addPepperoni()
            .build();
        System.out.println(pizza.getDescription());
    }
}""",
    "factory": """// ─── EXAMPLE 2: PLUGGABLE LOGGER FACTORY ──────────────────────────────────
interface Logger { void log(String msg); }

abstract class LoggerFactory {
    public abstract Logger createLogger();
    public void logMessage(String msg) {
        Logger logger = createLogger();
        logger.log(msg);
    }
}

class ConsoleLogger implements Logger {
    public void log(String msg) { System.out.println("Console: " + msg); }
}
class ConsoleLoggerFactory extends LoggerFactory {
    public Logger createLogger() { return new ConsoleLogger(); }
}

public class Main {
    public static void main(String[] args) {
        LoggerFactory factory = new ConsoleLoggerFactory();
        factory.logMessage("Hello from Factory Method!");
    }
}""",
    "objectpool": """// ─── EXAMPLE 2: WORKER THREAD OBJECT POOL ─────────────────────────────────
import java.util.*;

class WorkerThread {
    private final int id;
    public WorkerThread(int id) { this.id = id; }
    public void runTask(String task) { System.out.println("Thread " + id + " running: " + task); }
}

class ThreadPool {
    private final List<WorkerThread> available = new ArrayList<>();
    public ThreadPool(int size) {
        for (int i = 1; i <= size; i++) available.add(new WorkerThread(i));
    }
    public synchronized WorkerThread acquire() {
        return available.isEmpty() ? null : available.remove(0);
    }
    public synchronized void release(WorkerThread t) {
        available.add(t);
    }
}

public class Main {
    public static void main(String[] args) {
        ThreadPool pool = new ThreadPool(2);
        WorkerThread t1 = pool.acquire();
        if (t1 != null) {
            t1.runTask("Compute Matrix");
            pool.release(t1);
        }
    }
}""",
    "prototype": """// ─── EXAMPLE 2: GAME MONSTER CLONING PROTOTYPE ────────────────────────────
interface MonsterPrototype {
    MonsterPrototype clone();
    void attack();
}

class Orc implements MonsterPrototype {
    private int health;
    public Orc(int health) { this.health = health; }
    public Orc clone() { return new Orc(this.health); }
    public void attack() { System.out.println("Orc swings club! Health: " + health); }
}

class Dragon implements MonsterPrototype {
    private int firePower;
    public Dragon(int firePower) { this.firePower = firePower; }
    public Dragon clone() { return new Dragon(this.firePower); }
    public void attack() { System.out.println("Dragon breathes fire! Power: " + firePower); }
}

public class Main {
    public static void main(String[] args) {
        Orc originalOrc = new Orc(100);
        Orc clonedOrc = originalOrc.clone();
        clonedOrc.attack();
    }
}""",
    "singleton": """// ─── EXAMPLE 2: THREAD-SAFE LAZY HOLDER SINGLETON ───────────────────────
class ConfigurationManager {
    private ConfigurationManager() {}
    
    private static class Holder {
        private static final ConfigurationManager INSTANCE = new ConfigurationManager();
    }
    
    public static ConfigurationManager getInstance() {
        return Holder.INSTANCE;
    }
    
    public void printConfig() {
        System.out.println("Lazy holder singleton config loaded successfully.");
    }
}

public class Main {
    public static void main(String[] args) {
        ConfigurationManager config = ConfigurationManager.getInstance();
        config.printConfig();
    }
}""",
    "adapter": """// ─── EXAMPLE 2: ANALYTICS SDK ADAPTER ──────────────────────────────────────
import java.util.*;

interface AnalyticsTracker { void trackEvent(String name); }

// Legacy SDK with incompatible interface
class GoogleAnalyticsSDK {
    public void sendEventData(String actionName, Map<String, String> metadata) {
        System.out.println("GA Tracking event: " + actionName);
    }
}

class GoogleAnalyticsAdapter implements AnalyticsTracker {
    private final GoogleAnalyticsSDK sdk;
    public GoogleAnalyticsAdapter(GoogleAnalyticsSDK sdk) { this.sdk = sdk; }
    public void trackEvent(String name) {
        sdk.sendEventData(name, new HashMap<>());
    }
}

public class Main {
    public static void main(String[] args) {
        GoogleAnalyticsSDK gaSdk = new GoogleAnalyticsSDK();
        AnalyticsTracker tracker = new GoogleAnalyticsAdapter(gaSdk);
        tracker.trackEvent("User_Login");
    }
}""",
    "bridge": """// ─── EXAMPLE 2: PAYMENT GATEWAY BRIDGE ──────────────────────────────────────
interface PaymentProcessor { void process(double amount); }

abstract class PaymentType {
    protected PaymentProcessor processor;
    protected PaymentType(PaymentProcessor p) { this.processor = p; }
    public abstract void pay(double amount);
}

class CardPayment extends PaymentType {
    public CardPayment(PaymentProcessor p) { super(p); }
    public void pay(double amount) { processor.process(amount); }
}

class StripeProcessor implements PaymentProcessor {
    public void process(double amount) { System.out.println("Stripe card payment processed: " + amount); }
}

public class Main {
    public static void main(String[] args) {
        PaymentProcessor stripe = new StripeProcessor();
        PaymentType payment = new CardPayment(stripe);
        payment.pay(100.50);
    }
}""",
    "composite": """// ─── EXAMPLE 2: ORG EMPLOYEES COMPOSITE ─────────────────────────────────────
import java.util.*;

interface Employee { void showDetails(); }

class Developer implements Employee {
    private final String name;
    public Developer(String name) { this.name = name; }
    public void showDetails() { System.out.println("Dev: " + name); }
}

class Manager implements Employee {
    private final String name;
    private final List<Employee> subordinates = new ArrayList<>();
    public Manager(String name) { this.name = name; }
    public void addSubordinate(Employee e) { subordinates.add(e); }
    public void showDetails() {
        System.out.println("Manager: " + name);
        for (Employee e : subordinates) e.showDetails();
    }
}

public class Main {
    public static void main(String[] args) {
        Developer dev1 = new Developer("Alice");
        Developer dev2 = new Developer("Bob");
        Manager mgr = new Manager("Charlie");
        mgr.addSubordinate(dev1);
        mgr.addSubordinate(dev2);
        mgr.showDetails();
    }
}""",
    "decorator": """// ─── EXAMPLE 2: HTML TEXT FORMATTING DECORATOR ────────────────────────────
interface Text { String format(); }

class PlainText implements Text {
    private final String val;
    public PlainText(String val) { this.val = val; }
    public String format() { return val; }
}

abstract class TextDecorator implements Text {
    protected Text text;
    public TextDecorator(Text t) { this.text = t; }
}

class BoldText extends TextDecorator {
    public BoldText(Text t) { super(t); }
    public String format() { return "<b>" + text.format() + "</b>"; }
}

public class Main {
    public static void main(String[] args) {
        Text plain = new PlainText("Hello World");
        Text bold = new BoldText(plain);
        System.out.println(bold.format());
    }
}""",
    "facade": """// ─── EXAMPLE 2: E-COMMERCE CHECKOUT FACADE ────────────────────────────────
class PaymentGateway { void pay() { System.out.println("Payment authorized."); } }
class Inventory { boolean isAvailable() { return true; } }
class Shipping { void ship() { System.out.println("Order shipped."); } }

class CheckoutFacade {
    private final PaymentGateway payment = new PaymentGateway();
    private final Inventory inventory = new Inventory();
    private final Shipping shipping = new Shipping();
    
    public void checkout() {
        if (inventory.isAvailable()) {
            payment.pay();
            shipping.ship();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        CheckoutFacade checkout = new CheckoutFacade();
        checkout.checkout();
    }
}""",
    "flyweight": """// ─── EXAMPLE 2: PARTICLE SYSTEM GAME FLYWEIGHT ───────────────────────────
import java.util.*;

// Shared Flyweight State
class SharedParticleModel {
    private final String texture;
    private final String color;
    public SharedParticleModel(String texture, String color) {
        this.texture = texture;
        this.color = color;
    }
    public void draw(int x, int y) {
        System.out.println("Drawing particle (" + texture + ", " + color + ") at " + x + "," + y);
    }
}

// Extrinsic Context State
class Particle {
    private final int x, y;
    private final SharedParticleModel model;
    public Particle(int x, int y, SharedParticleModel model) {
        this.x = x;
        this.y = y;
        this.model = model;
    }
    public void render() {
        model.draw(x, y);
    }
}

public class Main {
    public static void main(String[] args) {
        SharedParticleModel model = new SharedParticleModel("star.png", "red");
        Particle p1 = new Particle(10, 20, model);
        Particle p2 = new Particle(15, 30, model);
        p1.render();
        p2.render();
    }
}""",
    "proxy": """// ─── EXAMPLE 2: ACCESS CONTROL PROTECTION PROXY ──────────────────────────
interface AccessControl { void requestResource(); }

class RealAccess implements AccessControl {
    public void requestResource() { System.out.println("Fetching secured files..."); }
}

class ProtectionProxy implements AccessControl {
    private final RealAccess realAccess = new RealAccess();
    private final String userRole;
    public ProtectionProxy(String role) { this.userRole = role; }
    public void requestResource() {
        if ("ADMIN".equalsIgnoreCase(userRole)) {
            realAccess.requestResource();
        } else {
            System.out.println("Access Denied: Admin role required.");
        }
    }
}

public class Main {
    public static void main(String[] args) {
        AccessControl adminProxy = new ProtectionProxy("ADMIN");
        AccessControl userProxy = new ProtectionProxy("USER");
        adminProxy.requestResource();
        userProxy.requestResource();
    }
}""",
    "chainofresponsibility": """// ─── EXAMPLE 2: SUPPORT ESCALATION CHAIN ───────────────────────────────
abstract class SupportHandler {
    protected SupportHandler next;
    public void setNext(SupportHandler n) { this.next = n; }
    public abstract void handleRequest(int severity);
}

class Tier1Support extends SupportHandler {
    public void handleRequest(int severity) {
        if (severity <= 1) System.out.println("Tier 1 handled ticket.");
        else if (next != null) next.handleRequest(severity);
    }
}

class Tier2Support extends SupportHandler {
    public void handleRequest(int severity) {
        System.out.println("Tier 2 handled ticket.");
    }
}

public class Main {
    public static void main(String[] args) {
        SupportHandler t1 = new Tier1Support();
        SupportHandler t2 = new Tier2Support();
        t1.setNext(t2);
        
        t1.handleRequest(1);
        t1.handleRequest(2);
    }
}""",
    "command": """// ─── EXAMPLE 2: HOME AUTOMATION COMMAND ───────────────────────────────────
interface Command { void execute(); }

class Light {
    public void turnOn() { System.out.println("Home Light ON"); }
}

class LightOnCommand implements Command {
    private final Light light;
    public LightOnCommand(Light light) { this.light = light; }
    public void execute() { light.turnOn(); }
}

class SmartRemote {
    private Command slot;
    public void setCommand(Command c) { this.slot = c; }
    public void pressButton() { slot.execute(); }
}

public class Main {
    public static void main(String[] args) {
        Light livingRoomLight = new Light();
        Command turnOn = new LightOnCommand(livingRoomLight);
        SmartRemote remote = new SmartRemote();
        remote.setCommand(turnOn);
        remote.pressButton();
    }
}""",
    "interpreter": """// ─── EXAMPLE 2: MATH EXPRESSION EVALUATOR INTERPRETER ──────────────────────
import java.util.*;

interface Expression { int interpret(Map<String, Integer> variables); }

class NumberExpression implements Expression {
    private final int number;
    public NumberExpression(int number) { this.number = number; }
    public int interpret(Map<String, Integer> vars) { return number; }
}

class VariableExpression implements Expression {
    private final String name;
    public VariableExpression(String name) { this.name = name; }
    public int interpret(Map<String, Integer> vars) {
        return vars.getOrDefault(name, 0);
    }
}

public class Main {
    public static void main(String[] args) {
        Expression num = new NumberExpression(42);
        Map<String, Integer> vars = new HashMap<>();
        System.out.println("Interpreted number: " + num.interpret(vars));
    }
}""",
    "iterator": """// ─── EXAMPLE 2: SOCIAL NETWORK ITERATOR ──────────────────────────────────
import java.util.*;

interface Iterator<T> { boolean hasNext(); T next(); }

class SocialIterator implements Iterator<String> {
    private final List<String> profiles;
    private int position = 0;
    public SocialIterator(List<String> list) { this.profiles = list; }
    public boolean hasNext() { return position < profiles.size(); }
    public String next() { return profiles.get(position++); }
}

public class Main {
    public static void main(String[] args) {
        List<String> friends = Arrays.asList("Dave", "Elena", "Frank");
        SocialIterator it = new SocialIterator(friends);
        while (it.hasNext()) {
            System.out.println("Friend: " + it.next());
        }
    }
}""",
    "mediator": """// ─── EXAMPLE 2: CHAT HUB MEDIATOR ──────────────────────────────────────────
import java.util.*;

interface ChatMediator { void sendMessage(String msg, User user); void addUser(User u); }

abstract class User {
    protected ChatMediator mediator;
    protected String name;
    public User(ChatMediator m, String name) { this.mediator = m; this.name = name; }
    public abstract void send(String msg);
    public abstract void receive(String msg);
}

class ChatUser extends User {
    public ChatUser(ChatMediator m, String name) { super(m, name); }
    public void send(String msg) {
        System.out.println(name + " sends: " + msg);
        mediator.sendMessage(msg, this);
    }
    public void receive(String msg) {
        System.out.println(name + " received: " + msg);
    }
}

class ChatRoom implements ChatMediator {
    private final List<User> users = new ArrayList<>();
    public void addUser(User u) { users.add(u); }
    public void sendMessage(String msg, User sender) {
        for (User u : users) {
            if (u != sender) u.receive(msg);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        ChatMediator mediator = new ChatRoom();
        User u1 = new ChatUser(mediator, "George");
        User u2 = new ChatUser(mediator, "Hannah");
        mediator.addUser(u1);
        mediator.addUser(u2);
        u1.send("Hello everyone!");
    }
}""",
    "memento": """// ─── EXAMPLE 2: TEXT HISTORY UNDO MEMENTO ───────────────────────────────
class TextState {
    private final String text;
    public TextState(String t) { this.text = t; }
    public String getText() { return text; }
}

class TextEditor {
    private String text = "";
    public void write(String val) { text += val; }
    public TextState save() { return new TextState(text); }
    public void restore(TextState m) { this.text = m.getText(); }
    public String getText() { return text; }
}

public class Main {
    public static void main(String[] args) {
        TextEditor editor = new TextEditor();
        editor.write("Version 1. ");
        TextState state1 = editor.save();
        editor.write("Version 2.");
        System.out.println("Current: " + editor.getText());
        editor.restore(state1);
        System.out.println("Restored: " + editor.getText());
    }
}""",
    "observer": """// ─── EXAMPLE 2: SYSTEM EVENT OBSERVER ──────────────────────────────────────
import java.util.*;

interface Observer { void update(String eventType); }

class EventManager {
    private final List<Observer> observers = new ArrayList<>();
    public void addListener(Observer o) { observers.add(o); }
    public void triggerEvent(String type) {
        for (Observer o : observers) o.update(type);
    }
}

class SystemLogger implements Observer {
    public void update(String eventType) { System.out.println("Logger: handling event " + eventType); }
}

public class Main {
    public static void main(String[] args) {
        EventManager em = new EventManager();
        em.addListener(new SystemLogger());
        em.triggerEvent("Disk_Full");
    }
}""",
    "state": """// ─── EXAMPLE 2: ORDER PROCESSING STATE ────────────────────────────────────
interface OrderState { void next(OrderContext ctx); }

class OrderContext {
    private OrderState state;
    public OrderContext(OrderState initial) { this.state = initial; }
    public void setState(OrderState state) { this.state = state; }
    public void proceed() { state.next(this); }
}

class PlacedState implements OrderState {
    public void next(OrderContext ctx) {
        System.out.println("Processing payment...");
        ctx.setState(new PaidState());
    }
}

class PaidState implements OrderState {
    public void next(OrderContext ctx) { System.out.println("Shipping order..."); }
}

public class Main {
    public static void main(String[] args) {
        OrderContext ctx = new OrderContext(new PlacedState());
        ctx.proceed();
        ctx.proceed();
    }
}""",
    "strategy": """// ─── EXAMPLE 2: ROUTE NAVIGATION STRATEGY ─────────────────────────────────
interface RouteStrategy { void buildRoute(String start, String end); }

class WalkingStrategy implements RouteStrategy {
    public void buildRoute(String s, String e) { System.out.println("Generating walking route from " + s + " to " + e); }
}

class DrivingStrategy implements RouteStrategy {
    public void buildRoute(String s, String e) { System.out.println("Generating driving route from " + s + " to " + e); }
}

class Navigator {
    private RouteStrategy strategy;
    public void setStrategy(RouteStrategy s) { this.strategy = s; }
    public void build(String s, String e) { strategy.buildRoute(s, e); }
}

public class Main {
    public static void main(String[] args) {
        Navigator nav = new Navigator();
        nav.setStrategy(new WalkingStrategy());
        nav.build("Office", "Gym");
    }
}""",
    "templatemethod": """// ─── EXAMPLE 2: DRINK MAKER PIPELINE ────────────────────────────────────────
abstract class BeverageMaker {
    public final void makeBeverage() {
        boilWater();
        brew();
        pourInCup();
    }
    private void boilWater() { System.out.println("Water boiled."); }
    private void pourInCup() { System.out.println("Beverage poured."); }
    protected abstract void brew();
}

class TeaMaker extends BeverageMaker {
    protected void brew() { System.out.println("Steeping tea leaves."); }
}

public class Main {
    public static void main(String[] args) {
        BeverageMaker maker = new TeaMaker();
        maker.makeBeverage();
    }
}""",
    "visitor": """// ─── EXAMPLE 2: VISITOR TAX CALCULATOR ────────────────────────────────────
interface CartVisitor { double visit(Book book); }

interface Item { double accept(CartVisitor visitor); }

class Book implements Item {
    private final double price;
    public Book(double p) { this.price = p; }
    public double getPrice() { return price; }
    public double accept(CartVisitor v) { return v.visit(this); }
}

class TaxCalculator implements CartVisitor {
    public double visit(Book book) {
        return book.getPrice() * 1.05; // 5% tax
    }
}

public class Main {
    public static void main(String[] args) {
        Item book = new Book(100.0);
        CartVisitor calc = new TaxCalculator();
        System.out.println("Total price with tax: " + book.accept(calc));
    }
}""",
    "mvc": """// ─── EXAMPLE 2: TASK LIST DASHBOARD MVC ────────────────────────────────────
class TaskModel {
    private String title;
    public TaskModel(String t) { this.title = t; }
    public String getTitle() { return title; }
}

class TaskView {
    public void showTask(TaskModel m) { System.out.println("Task Dashboard: " + m.getTitle()); }
}

class TaskController {
    private TaskModel model;
    private TaskView view;
    public TaskController(TaskModel m, TaskView v) { this.model = m; this.view = v; }
    public void updateView() { view.showTask(model); }
}

public class Main {
    public static void main(String[] args) {
        TaskModel model = new TaskModel("Implement MVC Pattern");
        TaskView view = new TaskView();
        TaskController controller = new TaskController(model, view);
        controller.updateView();
    }
}""",
    "nullobject": """// ─── EXAMPLE 2: EMPTY ROUTER FALLBACK ─────────────────────────────────────
interface Router { void route(String destination); }

class RealRouter implements Router {
    public void route(String dest) { System.out.println("Routing client to " + dest); }
}

class NullRouter implements Router {
    public void route(String dest) { /* Safe mock NOP */ }
}

public class Main {
    public static void main(String[] args) {
        Router real = new RealRouter();
        Router fallback = new NullRouter();
        real.route("Server A");
        fallback.route("Server B");
    }
}"""
}
EXPLANATIONS = {
    "abstractfactory": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A cross-platform UI theme manager supporting Dark and Light skins consistently.\nWHERE THE PATTERN FITS IN: ThemeFactory acts as the Abstract Factory. DarkThemeFactory and LightThemeFactory are Concrete Factories creating matching Button and Checkbox products.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A device component supplier manufacturing Apple vs Samsung charger and screen parts.\nWHERE THE PATTERN FITS IN: DeviceFactory is the Abstract Factory interface. AppleFactory and SamsungFactory represent Concrete Factories manufacturing matching Charger and Screen products."
    },
    "builder": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A complex rich-text Document exporter assembling headers, bodies, and footers step-by-step.\nWHERE THE PATTERN FITS IN: DocumentBuilder acts as the Builder interface, defining individual assembly operations. Document is the Product being built.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A dynamic Pizza ordering system enabling highly customized toppings and crust sizes.\nWHERE THE PATTERN FITS IN: The static nested class Pizza.Builder is the Builder, allowing method chaining before calling .build() to produce a Pizza Product."
    },
    "factory": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A notifications delivery framework routing alerts via Email, SMS, or Push channels.\nWHERE THE PATTERN FITS IN: NotificationFactory acts as the Creator. EmailNotificationFactory and SMSNotificationFactory represent Concrete Creators overriding the factory method to return matching product subclasses.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A pluggable logger factory outputting logs to console or system files.\nWHERE THE PATTERN FITS IN: LoggerFactory is the Creator declaring createLogger(). ConsoleLoggerFactory acts as the Concrete Creator returning a ConsoleLogger product."
    },
    "objectpool": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A database connection manager reusing a static set of heavy socket connections.\nWHERE THE PATTERN FITS IN: DatabaseConnectionPool acts as the Pool manager, tracking active and idle Connection client instances to throttle load.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A multithreaded task executive managing worker threads in a game loop.\nWHERE THE PATTERN FITS IN: ThreadPool is the Pool. WorkerThread is the reusable Object being acquired, executed, and released back to prevent garbage collector overhead."
    },
    "prototype": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A user authorization registry copying pre-configured permission templates (Admin, Guest).\nWHERE THE PATTERN FITS IN: UserPrototype is the Prototype interface declaring clone(). AdminPrototype and GuestPrototype are Concrete Prototypes cloned dynamically.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A game engine level generator spawning duplicate waves of Orc and Dragon monsters.\nWHERE THE PATTERN FITS IN: MonsterPrototype defines the prototype contract. Orc and Dragon are Concrete Prototypes cloned dynamically at runtime."
    },
    "singleton": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A centralized application Logger managing thread-safe disk writes globally.\nWHERE THE PATTERN FITS IN: Logger is the Singleton. The private constructor and double-checked locking lazy initialization ensure a single instance is accessed.",
        "ex2": "WHAT WE ARE IMPLEMENTING: An environment configuration manager loading environment variables safely.\nWHERE THE PATTERN FITS IN: ConfigurationManager uses the thread-safe Lazy Initialization Holder class pattern to manage its unique instance."
    },
    "adapter": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An XML-only analytics dashboard displaying weather forecasts retrieved from a third-party JSON API.\nWHERE THE PATTERN FITS IN: WeatherAdapter is the Adapter. It implements the target client interface XmlWeatherReporter and wraps the Adaptee JsonWeatherService.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A generic tracking pipeline integrating a legacy closed-source analytics SDK.\nWHERE THE PATTERN FITS IN: GoogleAnalyticsAdapter is the Adapter implementing AnalyticsTracker (Target) and delegating internally to GoogleAnalyticsSDK (Adaptee)."
    },
    "bridge": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A smart home network coupling multiple remote controllers with various home TVs.\nWHERE THE PATTERN FITS IN: RemoteControl is the Abstraction. TV is the Implementation interface. Concrete classes like SonyTV and SamsungTV implement it independently.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A checkout system matching different payment methods (Card, UPI) with various gateway processors.\nWHERE THE PATTERN FITS IN: PaymentType acts as the Abstraction. PaymentProcessor acts as the Implementation interface."
    },
    "composite": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A folder/file explorer calculating size on disk across nested structures.\nWHERE THE COMPONENT FITS IN: FileSystemNode is the Component. File is the Leaf. Directory represents the Composite containing lists of child nodes.",
        "ex2": "WHAT WE ARE IMPLEMENTING: An organizational HR chart showing reporting structures and calculating total payroll.\nWHERE THE COMPONENT FITS IN: Employee is the Component interface. Developer is the Leaf. Manager acts as the Composite managing lists of subordinate employees."
    },
    "decorator": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A database stream writer wrapping files with Compression and Encryption layers at runtime.\nWHERE THE DECORATOR FITS IN: DataStream is the Component. FileDataStream is the Concrete Component. DataStreamDecorator is the base Decorator class wrapped by EncryptionDecorator.",
        "ex2": "WHAT WE ARE IMPLEMENTING: An HTML email body compiler wrapping plain text with formatting decorators (bold, italic).\nWHERE THE DECORATOR FITS IN: Text is the Component interface. PlainText is the Concrete Component. TextDecorator represents the base Decorator, while BoldText acts as a Concrete Decorator."
    },
    "facade": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A smart home cinema controller turning on projectors, adjusting lights, and loading movies in one click.\nWHERE THE FACADE FITS IN: HomeTheaterFacade acts as the Facade, wrapping complex subsystems (Projector, SoundSystem, Lights) to expose a single watchMovie() method.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A microservice order broker handling product inventory, card charges, and shipping label printing.\nWHERE THE FACADE FITS IN: CheckoutFacade acts as the Facade simplifying interaction with complex components (PaymentGateway, Inventory, Shipping)."
    },
    "flyweight": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A rendering system for forest simulations displaying millions of tree instances.\nWHERE THE FLYWEIGHT FITS IN: TreeModel is the shared Flyweight (intrinsic color/texture). Tree holds extrinsic individual data (coordinates x, y). TreeFactory manages flyweight reuse.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A high-performance particle engine in a 2D game displaying thousands of visual effect sparks.\nWHERE THE FLYWEIGHT FITS IN: SharedParticleModel is the Flyweight (color, texture). Particle contains the extrinsic context (coordinates)."
    },
    "proxy": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A network video-loading gateway implementing an internal cache wrapper around a slow cloud storage SDK.\nWHERE THE PROXY FITS IN: VideoService is the Subject. RealVideoService is the Real Subject. ProxyVideoService is the Cache Proxy controlling access and caching results.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A security interceptor regulating access to administrative database control panels.\nWHERE THE PROXY FITS IN: AccessControl is the Subject. RealAccess is the Real Subject. ProtectionProxy is the Protection Proxy checking roles before delegating actions."
    },
    "chainofresponsibility": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A server logs dispatcher routing message blocks to Info, Warning, and Error listeners.\nWHERE THE HANDLER FITS IN: LoggerHandler is the Handler base class. InfoLogger and ErrorLogger are Concrete Handlers delegating messages down the chain using .setNext().",
        "ex2": "WHAT WE ARE IMPLEMENTING: A support ticket dispatcher routing issues based on customer tier and escalation rules.\nWHERE THE HANDLER FITS IN: SupportHandler is the Handler base class. Tier1Support and Tier2Support represent Concrete Handlers processing or forwarding tickets."
    },
    "command": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A text editing canvas providing complete copy, paste, and multi-level action undo/redo tracking.\nWHERE THE COMMAND FITS IN: Command is the Command interface declaring execute(). CopyCommand is a Concrete Command. Editor represents the Receiver. CommandInvoker triggers actions.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A smart-home universal remote executing physical activities across appliance nodes.\nWHERE THE COMMAND FITS IN: Command is the interface contract. LightOnCommand is a Concrete Command. SmartRemote acts as the Invoker triggering commands."
    },
    "interpreter": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A boolean logic evaluator resolving expressions like 'x AND true' at runtime.\nWHERE THE INTERPRETER FITS IN: Expression is the Abstract Expression. Constant and Variable are Terminal Expressions. And is a Non-Terminal Expression (combining nodes).",
        "ex2": "WHAT WE ARE IMPLEMENTING: A mathematical parser evaluating variables and constants in simple arithmetic subtrees.\nWHERE THE INTERPRETER FITS IN: Expression is the Abstract Expression interface. NumberExpression and VariableExpression represent Terminal Expressions."
    },
    "iterator": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A custom HR profiles directory enabling client traversal without exposing internal list implementations.\nWHERE THE ITERATOR FITS IN: ProfileIterator acts as the Iterator interface. ProfileCollection acts as the Aggregate collection exposing .createIterator().",
        "ex2": "WHAT WE ARE IMPLEMENTING: A social network feed crawler reading friend connection pools recursively.\nWHERE THE ITERATOR FITS IN: Iterator defines the traversal interface. SocialIterator represents the Concrete Iterator traversing profile arrays internally."
    },
    "mediator": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An aviation control tower regulating flight paths and runway clearances for multiple landing airplanes.\nWHERE THE MEDIATOR FITS IN: AirportControlTower acts as the Mediator. Flight acts as the Colleague interface. Planes communicate solely through the tower to prevent collisions.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A network chatroom server routing text messages across multiple active client screens.\nWHERE THE MEDIATOR FITS IN: ChatMediator is the Mediator. User is the Colleague interface. Users send messages via the central hub instead of coupling directly."
    },
    "memento": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A graphical canvas history buffer saving intermediate drafts to enable instant Ctrl-Z restores.\nWHERE THE MEMENTO FITS IN: CanvasState acts as the Memento storing values. CanvasEditor is the Originator whose internal state changes. History represents the Caretaker tracking history.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A backup utility in a text document workspace archiving snapshots before editing files.\nWHERE THE MEMENTO FITS IN: TextState is the Memento. TextEditor acts as the Originator managing states."
    },
    "observer": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An online store inventory monitor alerting waiting buyers immediately when an out-of-stock item is replenished.\nWHERE THE OBSERVER FITS IN: Subject is the Observable (e.g., Product). Observer is the Subscriber interface. Customer classes act as Concrete Observers.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A system-level hardware monitor notifying logs dispatchers about diagnostic warnings like low disk space.\nWHERE THE OBSERVER FITS IN: EventManager acts as the Subject. Observer is the listener contract. SystemLogger acts as a Concrete Observer."
    },
    "state": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A vending machine controlling item selection and coin insertion transitions.\nWHERE THE STATE FITS IN: VendingMachineState is the State interface. HasCoinState and NoCoinState represent Concrete States. VendingMachine acts as the Context tracking states.",
        "ex2": "WHAT WE ARE IMPLEMENTING: An order processing workflow transitioning orders from Placed to Paid to Shipped.\nWHERE THE STATE FITS IN: OrderState acts as the State interface. PlacedState and PaidState are Concrete States. OrderContext acts as the Context."
    },
    "strategy": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A check-out cart selecting pricing deductions (flat, percentage, or seasonal discounts) at checkout.\nWHERE THE STRATEGY FITS IN: DiscountStrategy is the Strategy interface. FlatDiscount and PercentageDiscount represent Concrete Strategies. CheckoutCart is the Context.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A GPS navigation application selecting optimal routing based on transportation mode.\nWHERE THE STRATEGY FITS IN: RouteStrategy is the Strategy interface. WalkingStrategy and DrivingStrategy act as Concrete Strategies. Navigator is the Context."
    },
    "templatemethod": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A continuous software delivery compiler specifying strict testing, building, and deployment pipelines.\nWHERE THE TEMPLATE METHOD FITS IN: BuildPipeline is the Abstract Class defining the template method runPipeline(). JavaBuildPipeline represents a Concrete Class customizing compiling.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A hot beverage assembly line enforcing boiling water and pouring guidelines while leaving brewing custom.\nWHERE THE TEMPLATE METHOD FITS IN: BeverageMaker is the Abstract Class. TeaMaker acts as a Concrete Class implementing the custom brew() hook."
    },
    "visitor": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An office suite document exporter formatting texts and diagrams to PDF or plain text formats cleanly.\nWHERE THE VISITOR FITS IN: DocumentElement is the Element interface accepting visitors. TextElement represents a Concrete Element. DocumentVisitor acts as the Visitor declaring visit().",
        "ex2": "WHAT WE ARE IMPLEMENTING: A shopping cart checkout system calculating sales tax across physical products and downloadable eBooks.\nWHERE THE VISITOR FITS IN: CartVisitor represents the Visitor interface. Item is the Element interface. Book is a Concrete Element. TaxCalculator is a Concrete Visitor."
    },
    "mvc": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A student details manager separating database tables from HTML UI widgets.\nWHERE THE MVC FITS IN: StudentModel is the Model. StudentView represents the View. StudentController acts as the Controller coordinating data updates and UI rerenders.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A task dashboard widget separating task status and items from rendering dashboards.\nWHERE THE MVC FITS IN: TaskModel represents the Model. TaskView represents the View. TaskController acts as the Controller."
    },
    "nullobject": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A telemetry pipeline using safe, do-nothing fallbacks to prevent manual null-checks.\nWHERE THE NULL OBJECT FITS IN: Logger is the abstraction. RealLogger is the active logging component. NullLogger acts as the Null Object acting as a safe, silent NOP.",
        "ex2": "WHAT WE ARE IMPLEMENTING: A network router fallback ensuring safe request routing even during network gateway disconnects.\nWHERE THE NULL OBJECT FITS IN: Router is the interface. RealRouter routes calls. NullRouter is the Null Object doing NOP safe handling."
    },
    
    # SOLID Principles (single example only)
    "singleresponsibility": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An order processing workflow composed of highly cohesive, single-focus subservices.\nWHERE THE PRINCIPLE FITS IN: The principle separates OrderValidator (validation), PricingService (pricing), OrderRepository (DB persistence), and NotificationService (notifications) instead of keeping them in a single massive OrderService."
    },
    "openclosed": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A payment processing system allowing new payment gateways to be added without modifying existing checkout code.\nWHERE THE PRINCIPLE FITS IN: The system defines a PaymentGateway interface that is open for extension via StripePayment or PayPalPayment, but closed for modification in the client PaymentService."
    },
    "liskovsubstitution": {
        "ex1": "WHAT WE ARE IMPLEMENTING: An autonomous vehicle simulator ensuring all subclasses behave safely when substituted for parent interfaces.\nWHERE THE PRINCIPLE FITS IN: The code demonstrates that substituting ElectricCar for Car behaves correctly without breaking core interfaces, whereas violations like ToyCar throwing exceptions break expectations."
    },
    "interfacesegregation": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A smart multifunction printer system where specialized machines implement only what they actually do.\nWHERE THE PRINCIPLE FITS IN: Split the monolithic Machine interface into highly cohesive interfaces: Printer, Scanner, and Fax. A basic printer implements only Printer, preventing unused methods."
    },
    "dependencyinversion": {
        "ex1": "WHAT WE ARE IMPLEMENTING: A user manager service decouples business logic from specific database engine classes.\nWHERE THE PRINCIPLE FITS IN: High-level UserService depends on the Database abstraction interface rather than concrete MySQLDatabase or MongoDBDatabase implementations, enabling seamless driver swaps."
    }
}

def wrap_comment_text(text, width=78):
    sections = text.replace("\\n", "\n").split("\n")
    wrapped_lines = []
    
    for i, section in enumerate(sections):
        section = section.strip()
        if not section:
            continue
            
        prefix = ""
        if ":" in section:
            pfx_candidate, rest = section.split(":", 1)
            pfx_candidate = pfx_candidate.strip()
            if pfx_candidate.startswith("WHAT WE ARE") or pfx_candidate.startswith("WHERE THE"):
                prefix = pfx_candidate + ":"
                section = rest.strip()
        
        if prefix:
            wrapped_lines.append(f"// {prefix}")
            
        words = section.split()
        current_line = "// "
        for word in words:
            if len(current_line) + len(word) + 1 > width:
                wrapped_lines.append(current_line.rstrip())
                current_line = "// " + word
            else:
                if current_line == "// ":
                    current_line += word
                else:
                    current_line += " " + word
        if current_line.strip() != "//":
            wrapped_lines.append(current_line.rstrip())
            
        if i < len(sections) - 1:
            wrapped_lines.append("//")
            
    return "\n".join(wrapped_lines)

def make_code_tabs_jsx(slug, java_code):
    java_code_escaped = java_code.replace("`", "\\`").replace("${", "\\${")
    
    ex1_desc = EXPLANATIONS.get(slug, {}).get("ex1", "")
    ex1_comment = ""
    if ex1_desc:
        ex1_comment = wrap_comment_text(ex1_desc) + "\n// ────────────────────────────────────────────────────────────────────────────\n"
        
    ex1_header = "// ─── EXAMPLE 1 ──────────────────────────────────────────────────────────────\n" + ex1_comment

    if slug in SECOND_EXAMPLES:
        example2 = SECOND_EXAMPLES[slug].strip()
        ex2_desc = EXPLANATIONS.get(slug, {}).get("ex2", "")
        if ex2_desc:
            parts2 = example2.split("\n", 1)
            header2 = parts2[0]
            body2 = parts2[1] if len(parts2) > 1 else ""
            
            ex2_comment = wrap_comment_text(ex2_desc) + "\n// ────────────────────────────────────────────────────────────────────────────"
            example2 = header2 + "\n" + ex2_comment + "\n" + body2
            
        example2_escaped = example2.replace("`", "\\`").replace("${", "\\${")
        
        return """        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `""" + ex1_header + java_code_escaped + """`
              },
              {
                label: "example2.java",
                language: "java",
                code: `""" + example2_escaped + """`
              }
            ]}
          />
        </div>"""
    else:
        return """        <div className="stack-md">
          <CodeTabs
            tabs={[
              {
                label: "example1.java",
                language: "java",
                code: `""" + ex1_header + java_code_escaped + """`
              }
            ]}
          />
        </div>"""

def unescape_js_template_literal(text):
    text = text.replace("\\\\", "___BACKSLASH_PLACEHOLDER___")
    text = text.replace("\\`", "`")
    text = text.replace("\\$", "$")
    text = text.replace('\\"', '"')
    text = text.replace("___BACKSLASH_PLACEHOLDER___", "\\")
    return text

def escape_raw_text_for_jsx(text):
    text = text.replace("{", '{"{"}').replace("}", '{"}"}')
    text = text.replace("<", "&lt;").replace(">", "&gt;")
    return text

def parse_markdown_to_jsx(text):
    text = escape_raw_text_for_jsx(text)
    text = re.sub(r'\*\*(.*?)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'`(.*?)`', r'<code>\1</code>', text)
    return text

def format_block_as_jsx(block):
    block = block.strip()
    if not block:
        return ""
    
    if block.startswith("* ") or block.startswith("- "):
        lines = block.split("\n")
        li_elements = []
        for line in lines:
            line = line.strip()
            if line.startswith("* ") or line.startswith("- "):
                content = line[2:].strip()
                li_elements.append(f"            <li>{parse_markdown_to_jsx(content)}</li>")
            elif line:
                li_elements.append(f"            {parse_markdown_to_jsx(line)}")
        return "          <ul>\n" + "\n".join(li_elements) + "\n          </ul>"
    
    if re.match(r'^\d+\.\s', block):
        lines = block.split("\n")
        li_elements = []
        for line in lines:
            line = line.strip()
            m = re.match(r'^\d+\.\s(.*)', line)
            if m:
                content = m.group(1).strip()
                li_elements.append(f"            <li>{parse_markdown_to_jsx(content)}</li>")
            elif line:
                li_elements.append(f"            {parse_markdown_to_jsx(line)}")
        return "          <ol>\n" + "\n".join(li_elements) + "\n          </ol>"

    return f"          <p>{parse_markdown_to_jsx(block)}</p>"

def is_markdown_table(block):
    lines = [l.strip() for l in block.strip().split("\n") if l.strip()]
    if len(lines) < 2:
        return False
    if not all("|" in l for l in lines):
        return False
    second_line = lines[1].replace(" ", "").replace("\t", "")
    if not second_line:
        return False
    if not all(c in "|-:" for c in second_line):
        return False
    if "-" not in second_line:
        return False
    return True

def format_table_as_jsx(block):
    table_lines = [l.strip() for l in block.strip().split("\n") if l.strip()]
    headers = []
    rows = []
    
    for line in table_lines:
        if line.startswith("|"):
            parts = [p.strip() for p in line.split("|")[1:-1]]
            if not headers:
                headers = [h if h else "Aspect" for h in parts]
            else:
                first_part = parts[0] if parts else ""
                clean_first = first_part.replace(" ", "").replace("-", "").replace(":", "")
                if not clean_first and "-" in first_part:
                    continue
                else:
                    row_dict = {}
                    for h, p in zip(headers, parts):
                        row_dict[h] = p
                    rows.append(row_dict)
    
    rows_str_list = []
    for row in rows:
        row_items = []
        for h in headers:
            val = row.get(h, "")
            val_escaped = val.replace('\\', '\\\\').replace('"', '\\"')
            row_items.append(f'              "{h}": "{val_escaped}"')
        rows_str_list.append("            {\n" + ",\n".join(row_items) + "\n            }")
    
    headers_escaped = [h.replace('\\', '\\\\').replace('"', '\\"') for h in headers]
    headers_str = ", ".join([f'"{h}"' for h in headers_escaped])
    rows_str = ",\n".join(rows_str_list)
    
    return f"""          <ContentTable
            headers={{[ {headers_str} ]}}
            rows={{[
{rows_str}
            ]}}
          />"""

def parse_section_content_with_code_blocks(content):
    pattern = r'(```\w*\n.*?```)'
    parts = re.split(pattern, content, flags=re.DOTALL)
    
    formatted_parts = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if part.startswith("```"):
            lang_match = re.match(r'^```(\w*)\n(.*?)```$', part, re.DOTALL)
            if lang_match:
                lang = lang_match.group(1)
                code = lang_match.group(2).strip()
                code_escaped = code.replace("`", "\\`").replace("${", "\\${")
                formatted_parts.append(f"""          <pre className="p-4 rounded bg-[#0c1017] text-[#e2e8f0] overflow-x-auto my-4 font-mono text-sm leading-relaxed">
            <code>{{`{code_escaped}`}}</code>
          </pre>""")
            else:
                formatted_parts.append(format_block_as_jsx(part))
        else:
            blocks = re.split(r'\n\s*\n', part)
            for b in blocks:
                b = b.strip()
                if not b:
                    continue
                if is_markdown_table(b):
                    formatted_parts.append(format_table_as_jsx(b))
                else:
                    formatted = format_block_as_jsx(b)
                    if formatted:
                        formatted_parts.append(formatted)
                    
    return "\n".join(formatted_parts)

def convert_markdown_body_to_jsx_sections(markdown_body, slug):
    markdown_body = markdown_body.replace("\r\n", "\n")
    markdown_body = unescape_js_template_literal(markdown_body)
    
    java_code = ""
    tabs_match = re.search(r'<!--\s*@tabs\s*-->(.*?)<!--\s*@endtabs\s*--', markdown_body, re.DOTALL)
    if not tabs_match:
        tabs_match = re.search(r'<!--\s*@tabs\s*-->(.*?)<!--\s*@endtabs\s*-->', markdown_body, re.DOTALL)
        
    if tabs_match:
        tabs_content = tabs_match.group(1)
        java_match = re.search(r'//\s*@java\s*\n(.*?)(?=\n//\s*@(python|c\+\+|cpp|csharp|go|typescript|javascript)|$)', tabs_content, re.DOTALL)
        if java_match:
            java_code = java_match.group(1).strip()
        else:
            fallback_match = re.search(r'```java\n(.*?)```', tabs_content, re.DOTALL)
            if fallback_match:
                java_code = fallback_match.group(1).strip()
                
        # Do not strip it globally, keep it in the markdown_body so it is processed in its section
        pass

    if slug == "interpreter" and not java_code:
        java_code = """// ─── EXAMPLE 1: BOOLEAN ALGEBRA EXPRESSION EVALUATOR ────────────────────────
import java.util.*;

interface Expression {
    boolean interpret(Map<String, Boolean> context);
}

class Constant implements Expression {
    private final boolean value;
    public Constant(boolean value) { this.value = value; }
    public boolean interpret(Map<String, Boolean> context) { return value; }
}

class Variable implements Expression {
    private final String name;
    public Variable(String name) { this.name = name; }
    public boolean interpret(Map<String, Boolean> context) {
        return context.getOrDefault(name, false);
    }
}

class And implements Expression {
    private final Expression left;
    private final Expression right;
    public And(Expression left, Expression right) {
        this.left = left;
        this.right = right;
    }
    public boolean interpret(Map<String, Boolean> context) {
        return left.interpret(context) && right.interpret(context);
    }
}

public class Main {
    public static void main(String[] args) {
        // Expression: x AND true
        Expression expr = new And(new Variable("x"), new Constant(true));
        
        Map<String, Boolean> context = new HashMap<>();
        context.put("x", true);
        
        System.out.println("Result: " + expr.interpret(context)); // Output: true
    }
}"""

    lines = markdown_body.split("\n")
    cleaned_lines = []
    in_meta_table = False
    for line in lines:
        stripped = line.strip()
        if stripped == "| | |":
            in_meta_table = True
            continue
        if any(marker in line for marker in ["**Study time**", "**Interview weight**", "**Appears in**"]):
            in_meta_table = True
            continue
        if in_meta_table:
            if not stripped:
                in_meta_table = False
                continue
            if stripped.startswith("#"):
                in_meta_table = False
            else:
                continue
        if stripped == "---":
            continue
        cleaned_lines.append(line)
    
    markdown_body = "\n".join(cleaned_lines)

    sections_split = re.split(r'(\n##\s+)', "\n" + markdown_body)
    cleaned_sections = []
    cleaned_sections.append(sections_split[0])
    
    i = 1
    while i < len(sections_split):
        header_marker = sections_split[i]
        section_body = sections_split[i+1]
        
        h_lower = section_body.lower()
        if "why it matters in interviews" in h_lower or "why interviewers ask" in h_lower or "why interviewer asks" in h_lower or "why to apply" in h_lower or "when to apply in a 45-minute" in h_lower:
            pass
        else:
            cleaned_sections.append(header_marker + section_body)
        i += 2
        
    markdown_body = "".join(cleaned_sections).strip()

    raw_sections = re.split(r'\n##\s+', "\n" + markdown_body)
    
    jsx_sections = []
    has_code_blueprint = False
    
    for sec in raw_sections[1:]:
        sec = sec.strip()
        if not sec:
            continue
        lines = sec.split("\n")
        header = lines[0].strip()
        content = "\n".join(lines[1:]).strip()
        
        header_lower = header.lower()
        
        if "revision" in header_lower or "card" in header_lower:
            continue
            
        if ("<!--" in content and "@tabs" in content):
            sec_type = "code-blueprint"
            icon = "💻"
            has_code_blueprint = True
        elif "concept" in header_lower or "core idea" in header_lower or "what problem" in header_lower or "the violation" in header_lower or "the fix" in header_lower or "significance" in header_lower or "the problem" in header_lower:
            sec_type = "requirements-scope"
            icon = "✦"
        elif "diagram" in header_lower or "architecture" in header_lower:
            sec_type = "class-diagram"
            icon = "◫"
        elif "implementation" in header_lower or "code" in header_lower or "pattern" in header_lower:
            sec_type = "code-blueprint"
            icon = "💻"
            has_code_blueprint = True
        elif "vs" in header_lower or "comparison" in header_lower or "trade-off" in header_lower or "tradeoff" in header_lower or "inheritance" in header_lower or "traps" in header_lower:
            sec_type = "trade-offs"
            icon = "⚖"
        elif "appears" in header_lower or "real-world" in header_lower or "example" in header_lower or "where" in header_lower:
            sec_type = "additional-considerations"
            icon = "🧩"
        else:
            sec_type = "additional-considerations"
            icon = "✦"
            
        sec_title = header
        if sec_type == "code-blueprint":
            if header_lower in ["implementation", "code", "the pattern", "pattern"]:
                sec_title = "Implementation"
            else:
                sec_title = header
            
        if sec_type == "class-diagram":
            diagram_match = re.search(r'```text\n(.*?)```', content, re.DOTALL)
            if not diagram_match:
                diagram_match = re.search(r'```\n(.*?)```', content, re.DOTALL)
            
            diagram = diagram_match.group(1).strip() if diagram_match else content.strip("`").strip()
            diagram_escaped = diagram.replace("`", "\\`").replace("${", "\\${")
            
            jsx_content = "        <div className=\"stack-md\">\n          <AsciiDiagram diagram={`" + diagram_escaped + "`} />\n        </div>"
            
        elif sec_type == "code-blueprint":
            if not java_code:
                tabs_match_local = re.search(r'<!--\s*@tabs\s*-->(.*?)<!--\s*@endtabs\s*--', content, re.DOTALL)
                if not tabs_match_local:
                    tabs_match_local = re.search(r'<!--\s*@tabs\s*-->(.*?)<!--\s*@endtabs\s*-->', content, re.DOTALL)
                if tabs_match_local:
                    tabs_content = tabs_match_local.group(1)
                    java_match = re.search(r'//\s*@java\s*\n(.*?)(?=\n//\s*@(python|c\+\+|cpp|csharp|go|typescript|javascript)|$)', tabs_content, re.DOTALL)
                    if java_match:
                        java_code = java_match.group(1).strip()
                    else:
                        fallback_match = re.search(r'```java\n(.*?)```', tabs_content, re.DOTALL)
                        if fallback_match:
                            java_code = fallback_match.group(1).strip()
            
            clean_content = re.sub(r'<!--\s*@tabs\s*-->.*?<!--\s*@endtabs\s*-->', '', content, flags=re.DOTALL)
            clean_content = re.sub(r'<!--\s*@tabs\s*-->.*?<!--\s*@endtabs\s*--', '', clean_content, flags=re.DOTALL).strip()
            
            tabs_jsx = make_code_tabs_jsx(slug, java_code)
            if clean_content:
                jsx_content = "        <>\n        <div className=\"stack-md\">\n" + parse_section_content_with_code_blocks(clean_content) + "\n        </div>\n" + tabs_jsx + "\n        </>"
            else:
                jsx_content = tabs_jsx
            
        else:
            jsx_content = "        <div className=\"stack-md\">\n" + parse_section_content_with_code_blocks(content) + "\n        </div>"
            
        jsx_sections.append(f"""    {{
      type: "{sec_type}",
      title: "{sec_title}",
      icon: "{icon}",
      content: (
{jsx_content}
      ),
    }}""")
        
    if not has_code_blueprint and java_code:
        jsx_content = make_code_tabs_jsx(slug, java_code)
        
        jsx_sections.append(f"""    {{
      type: "code-blueprint",
      title: "Implementation",
      icon: "💻",
      content: (
{jsx_content}
      ),
    }}""")
        
    return java_code, ",\n".join(jsx_sections)

template = """import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { ContentTable } from "@/content/components/content-table";

export const title = "__TITLE__";
export const summary = "__SUMMARY__";

export const content: ProblemContent = {
  slug: "__SLUG__",
  title: "__TITLE__",
  order: 1,
  sections: [
__SECTIONS__
  ],
};
"""

for fname in files:
    fpath = os.path.join(patterns_dir, fname)
    with open(fpath, "r", encoding="utf-8") as f:
        file_content = f.read()
        
    title_match = re.search(r'export const title\s*=\s*(["\'])(.*?)\1;', file_content, re.DOTALL)
    summary_match = re.search(r'export const summary\s*=\s*(["\'])(.*?)\1;', file_content, re.DOTALL)
    
    idx = file_content.find("export const content = `")
    if idx == -1:
        idx = file_content.find("export const content =`")
        
    if idx == -1 or not title_match:
        print(f"Skipping {fname} (could not parse title/content)")
        continue
        
    title = title_match.group(2)
    summary = summary_match.group(2) if summary_match else f"Walkthrough of the {title} design pattern."
    if summary == "| | |" or summary == "| | | ":
        summary = f"Walkthrough of the {title} design pattern."
        
    start_quote = file_content.find("`", idx)
    end_quote = file_content.rfind("`")
    markdown_body_raw = file_content[start_quote + 1 : end_quote]
    
    markdown_body = markdown_body_raw.strip()
    if markdown_body.startswith("#"):
        lines_body = markdown_body.split("\n", 1)
        if len(lines_body) > 1:
            markdown_body = lines_body[1].strip()
            
    slug = os.path.splitext(fname)[0]
    
    java_code, sections_jsx = convert_markdown_body_to_jsx_sections(markdown_body, slug)
    
    output_content = template
    output_content = output_content.replace("__TITLE__", title)
    output_content = output_content.replace("__SUMMARY__", summary)
    output_content = output_content.replace("__SLUG__", slug)
    output_content = output_content.replace("__SECTIONS__", sections_jsx)

    new_fpath = os.path.join(patterns_dir, slug + ".tsx")
    with open(new_fpath, "w", encoding="utf-8") as f:
        f.write(output_content)
        
    print(f"Successfully converted {fname} -> {slug}.tsx")
    os.remove(fpath)
    print(f"Removed old file {fname}")

print("All design-pattern files converted to .tsx!")
