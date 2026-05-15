export const title = "Flyweight Pattern";
export const summary = "| | |";
export const content = `# Flyweight Pattern

| | |
|---|---|
| **Study time** | 5 min |
| **Interview weight** | Low — optimization pattern for memory efficiency |
| **Appears in** | Text editor (character glyph sharing), Game (particle/entity sharing), Cache pooling |

## What Problem It Solves

When you have a large number of fine-grained objects that share common (intrinsic) state. Instead of each object storing the same data, share the intrinsic state across instances.

## The Pattern

<!-- @tabs -->
// @java
// --- Flyweight (shared intrinsic state) ---
class CharacterGlyph {
    private final char character;        // Intrinsic: shared across all instances of 'A'
    private final String fontFamily;
    private final int fontSize;

    public CharacterGlyph(char character, String fontFamily, int fontSize) {
        this.character = character;
        this.fontFamily = fontFamily;
        this.fontSize = fontSize;
    }

    public void render(int x, int y, String color) {  // Extrinsic state passed in
        System.out.println("  Render '" + character + "' at (" + x + "," + y + ") font=" + fontFamily + "/" + fontSize + " color=" + color);
    }
}

// --- Flyweight factory ---
class GlyphFactory {
    private final java.util.Map<String, CharacterGlyph> pool = new java.util.HashMap<>();

    public CharacterGlyph getGlyph(char c, String fontFamily, int fontSize) {
        String key = c + ":" + fontFamily + ":" + fontSize;
        return pool.computeIfAbsent(key, k -> new CharacterGlyph(c, fontFamily, fontSize));
    }

    public int poolSize() { return pool.size(); }
}

public class Main {
    public static void main(String[] args) {
        GlyphFactory factory = new GlyphFactory();

        // Render "HELLO" — 5 characters, but 'L' appears twice (shared)
        String text = "HELLO";
        int x = 0;
        for (char c : text.toCharArray()) {
            CharacterGlyph glyph = factory.getGlyph(c, "Arial", 12);
            glyph.render(x, 0, "black");
            x += 10;
        }

        System.out.println("Pool size: " + factory.poolSize() + " (instead of " + text.length() + ")");
    }
}
// @python
class CharacterGlyph:
    def __init__(self, char: str, font: str, size: int):
        self.char = char
        self.font = font
        self.size = size

    def render(self, x: int, y: int, color: str):
        print(f"  '{self.char}' at ({x},{y}) {self.font}/{self.size} {color}")

class GlyphFactory:
    def __init__(self):
        self._pool = {}

    def get_glyph(self, char: str, font: str, size: int):
        key = f"{char}:{font}:{size}"
        if key not in self._pool:
            self._pool[key] = CharacterGlyph(char, font, size)
        return self._pool[key]

    def pool_size(self): return len(self._pool)

if __name__ == "__main__":
    f = GlyphFactory()
    text = "HELLO"
    for i, c in enumerate(text):
        f.get_glyph(c, "Arial", 12).render(i * 10, 0, "black")
    print(f"Pool: {f.pool_size()} (was {len(text)})")
// @c++
#include <iostream>
#include <unordered_map>

class CharacterGlyph {
    char character;
    std::string font;
    int size;
public:
    CharacterGlyph(char c, std::string f, int s) : character(c), font(f), size(s) {}
    void render(int x, int y) {
        std::cout << "  '" << character << "' at " << x << "," << y << "\n";
    }
};

class GlyphFactory {
    std::unordered_map<std::string, CharacterGlyph*> pool;
public:
    CharacterGlyph* getGlyph(char c, const std::string& f, int s) {
        std::string key = std::string(1, c) + ":" + f + ":" + std::to_string(s);
        if (!pool.count(key)) pool[key] = new CharacterGlyph(c, f, s);
        return pool[key];
    }
};

int main() {
    GlyphFactory f;
    auto g = f.getGlyph('A', "Arial", 12);
    g->render(0, 0);
    return 0;
}
<!-- @endtabs -->

## 3-Minute Revision Card

- Flyweight = share intrinsic state across many objects to reduce memory
- Intrinsic = shared, immutable (character, font, size). Extrinsic = passed at call-time (position, color).
- Factory manages the pool of shared flyweights
- Not common in LLD interviews, but worth knowing for memory optimization contexts`;
