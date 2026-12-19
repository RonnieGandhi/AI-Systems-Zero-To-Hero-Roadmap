import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Food Recipe App";
export const summary = "Design a recipe management app supporting recipe creation with structured ingredients, unit conversion, dietary filter search, and serving-size scaling.";
export const category = "Lifestyle";
export const difficulty = 2;
export const keyFocus = "Unit Conversion, Filtering";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;

enum Unit {
    GRAMS("Weight", 1.0),
    KILOGRAMS("Weight", 1000.0),
    MILLILITERS("Volume", 1.0),
    LITERS("Volume", 1000.0),
    CUPS("Volume", 240.0),
    TABLESPOON("Volume", 15.0),
    TEASPOON("Volume", 5.0);

    private final String type;
    private final double baseFactor; // Factor to convert to base unit (Grams or Milliliters)

    Unit(String type, double baseFactor) {
        this.type = type;
        this.baseFactor = baseFactor;
    }

    public String getType() { return type; }
    public double getBaseFactor() { return baseFactor; }
}

enum DietaryTag {
    VEGETARIAN, VEGAN, GLUTEN_FREE, KETO, NUT_FREE
}

class Ingredient {
    private final String name;
    private final double quantity;
    private final Unit unit;

    public Ingredient(String name, double quantity, Unit unit) {
        this.name = name;
        this.quantity = quantity;
        this.unit = unit;
    }

    public String getName() { return name; }
    public double getQuantity() { return quantity; }
    public Unit getUnit() { return unit; }

    @Override
    public String toString() {
        return String.format("%.2f %s of %s", quantity, unit, name);
    }
}

class Recipe {
    private final String recipeId;
    private final String title;
    private final int baseServings;
    private final List<Ingredient> ingredients;
    private final List<String> instructions;
    private final Set<DietaryTag> dietaryTags;

    public Recipe(String recipeId, String title, int baseServings, List<Ingredient> ingredients, List<String> instructions, Set<DietaryTag> dietaryTags) {
        this.recipeId = recipeId;
        this.title = title;
        this.baseServings = baseServings;
        this.ingredients = ingredients;
        this.instructions = instructions;
        this.dietaryTags = dietaryTags;
    }

    public String getRecipeId() { return recipeId; }
    public String getTitle() { return title; }
    public int getBaseServings() { return baseServings; }
    public List<Ingredient> getIngredients() { return ingredients; }
    public List<String> getInstructions() { return instructions; }
    public Set<DietaryTag> getDietaryTags() { return dietaryTags; }

    @Override
    public String toString() {
        return "Recipe{title='" + title + "', tags=" + dietaryTags + "}";
    }
}

class UnitConverter {
    // Density table for cross-family conversions: IngredientName -> Density (grams per milliliter)
    private static final Map<String, Double> densities = new HashMap<>();

    static {
        densities.put("flour", 0.53);  // 0.53g per ml
        densities.put("sugar", 0.84);  // 0.84g per ml
        densities.put("milk", 1.03);   // 1.03g per ml
        densities.put("water", 1.00);  // 1.00g per ml
    }

    public static Ingredient convert(Ingredient ingredient, Unit targetUnit) {
        if (ingredient.getUnit() == targetUnit) {
            return ingredient;
        }

        double val = ingredient.getQuantity();
        Unit sourceUnit = ingredient.getUnit();
        String name = ingredient.getName().toLowerCase();

        // 1. Convert within the same family (e.g. Weight -> Weight)
        if (sourceUnit.getType().equals(targetUnit.getType())) {
            double valueInBase = val * sourceUnit.getBaseFactor();
            double targetValue = valueInBase / targetUnit.getBaseFactor();
            return new Ingredient(ingredient.getName(), targetValue, targetUnit);
        }

        // 2. Cross-family conversion using density (Volume <-> Weight)
        double density = densities.getOrDefault(name, 1.0); // Fallback density
        double volumeInMl;

        if ("Weight".equals(sourceUnit.getType())) {
            // Weight to Volume: grams / density = ml
            double grams = val * sourceUnit.getBaseFactor();
            volumeInMl = grams / density;
        } else {
            // Volume to Weight: ml * density = grams
            double ml = val * sourceUnit.getBaseFactor();
            volumeInMl = ml * density; // This is weight in grams
        }

        // Convert base value of destination family to target unit
        double targetVal = volumeInMl / targetUnit.getBaseFactor();
        return new Ingredient(ingredient.getName(), targetVal, targetUnit);
    }
}

class RecipeService {
    private final List<Recipe> recipes = new CopyOnWriteArrayList<>();

    public void addRecipe(Recipe recipe) {
        recipes.add(recipe);
    }

    public List<Ingredient> scaleRecipe(Recipe recipe, int targetServings) {
        double ratio = (double) targetServings / recipe.getBaseServings();
        return recipe.getIngredients().stream()
                .map(i -> new Ingredient(i.getName(), roundToSensibleFraction(i.getQuantity() * ratio), i.getUnit()))
                .collect(Collectors.toList());
    }

    private double roundToSensibleFraction(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    // Pantry matching score resolver
    public List<Recipe> findRecipesByIngredients(Set<String> availableIngredients, Set<DietaryTag> dietaryFilters) {
        Set<String> lowerAvailable = availableIngredients.stream()
                .map(String::toLowerCase)
                .collect(Collectors.toSet());

        return recipes.stream()
                .filter(r -> r.getDietaryTags().containsAll(dietaryFilters))
                .sorted((r1, r2) -> {
                    double score1 = getMatchScore(r1, lowerAvailable);
                    double score2 = getMatchScore(r2, lowerAvailable);
                    return Double.compare(score2, score1); // Descending score
                })
                .collect(Collectors.toList());
    }

    private double getMatchScore(Recipe recipe, Set<String> lowerAvailable) {
        if (recipe.getIngredients().isEmpty()) return 0.0;
        
        long matches = recipe.getIngredients().stream()
                .map(i -> i.getName().toLowerCase())
                .filter(lowerAvailable::contains)
                .count();

        return (double) matches / recipe.getIngredients().size();
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== STARTING FOOD RECIPE APP SIMULATION ===");
        RecipeService service = new RecipeService();

        // Create mock recipes
        List<Ingredient> cakeIngredients = List.of(
            new Ingredient("flour", 2.0, Unit.CUPS),
            new Ingredient("sugar", 200.0, Unit.GRAMS),
            new Ingredient("milk", 1.0, Unit.CUPS)
        );
        Recipe sweetCake = new Recipe("r1", "Sweet Cake", 4, cakeIngredients, List.of("Mix", "Bake"), Set.of(DietaryTag.VEGETARIAN));

        List<Ingredient> breadIngredients = List.of(
            new Ingredient("flour", 3.0, Unit.CUPS),
            new Ingredient("water", 1.5, Unit.CUPS)
        );
        Recipe veganBread = new Recipe("r2", "Vegan Bread", 6, breadIngredients, List.of("Knead", "Rise", "Bake"), Set.of(DietaryTag.VEGETARIAN, DietaryTag.VEGAN, DietaryTag.NUT_FREE));

        service.addRecipe(sweetCake);
        service.addRecipe(veganBread);

        // 1. Density-based conversion testing
        System.out.println("--- Density-Based Converter Test ---");
        Ingredient sugarInCups = new Ingredient("sugar", 2.0, Unit.CUPS);
        Ingredient sugarInGrams = UnitConverter.convert(sugarInCups, Unit.GRAMS);
        System.out.println("2 Cups of Sugar converted to Grams: " + sugarInGrams); // Uses density: 2 * 240 * 0.84 = 403.2g

        Ingredient milkInGrams = new Ingredient("milk", 500.0, Unit.GRAMS);
        Ingredient milkInCups = UnitConverter.convert(milkInGrams, Unit.CUPS);
        System.out.println("500g of Milk converted to Cups: " + milkInCups); // Uses density

        // 2. Scaling recipe servings
        System.out.println("\\n--- Recipe Ingestion Scaling Test ---");
        System.out.println("Scaling Sweet Cake from 4 servings to 12 servings:");
        List<Ingredient> scaled = service.scaleRecipe(sweetCake, 12);
        for (Ingredient ing : scaled) {
            System.out.println("  " + ing);
        }

        // 3. Pantry Match Matching Test
        System.out.println("\\n--- Pantry-based Match Ranking ---");
        Set<String> pantry = Set.of("flour", "water");
        System.out.println("Searching vegetarian recipes matching pantry items: " + pantry);
        List<Recipe> matched = service.findRecipesByIngredients(pantry, Set.of(DietaryTag.VEGETARIAN));
        for (Recipe r : matched) {
            System.out.println("  Matched Recipe: " + r.getTitle());
        }

        System.out.println("=== FOOD RECIPE APP SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum Unit {
  GRAMS = "GRAMS",
  KILOGRAMS = "KILOGRAMS",
  MILLILITERS = "MILLILITERS",
  LITERS = "LITERS",
  CUPS = "CUPS",
  TABLESPOON = "TABLESPOON",
  TEASPOON = "TEASPOON"
}

export type UnitType = "Weight" | "Volume";

export const UnitMetadata: Record<Unit, { type: UnitType; baseFactor: number }> = {
  [Unit.GRAMS]: { type: "Weight", baseFactor: 1.0 },
  [Unit.KILOGRAMS]: { type: "Weight", baseFactor: 1000.0 },
  [Unit.MILLILITERS]: { type: "Volume", baseFactor: 1.0 },
  [Unit.LITERS]: { type: "Volume", baseFactor: 1000.0 },
  [Unit.CUPS]: { type: "Volume", baseFactor: 240.0 },
  [Unit.TABLESPOON]: { type: "Volume", baseFactor: 15.0 },
  [Unit.TEASPOON]: { type: "Volume", baseFactor: 5.0 },
};

export enum DietaryTag {
  VEGETARIAN = "VEGETARIAN",
  VEGAN = "VEGAN",
  GLUTEN_FREE = "GLUTEN_FREE",
  KETO = "KETO",
  NUT_FREE = "NUT_FREE"
}

export interface Ingredient {
  name: string;
  quantity: number;
  unit: Unit;
}

export interface Recipe {
  recipeId: string;
  title: string;
  baseServings: number;
  ingredients: Ingredient[];
  instructions: string[];
  dietaryTags: Set<DietaryTag>;
}

export class UnitConverter {
  private static densities: Record<string, number> = {
    flour: 0.53,
    sugar: 0.84,
    milk: 1.03,
    water: 1.00
  };

  public static convert(ingredient: Ingredient, targetUnit: Unit): Ingredient {
    if (ingredient.unit === targetUnit) return ingredient;

    const sourceMeta = UnitMetadata[ingredient.unit];
    const targetMeta = UnitMetadata[targetUnit];
    const name = ingredient.name.toLowerCase();

    if (sourceMeta.type === targetMeta.type) {
      const baseValue = ingredient.quantity * sourceMeta.baseFactor;
      const targetValue = baseValue / targetMeta.baseFactor;
      return { name: ingredient.name, quantity: targetValue, unit: targetUnit };
    }

    const density = UnitConverter.densities[name] || 1.0;
    let volumeInMl = 0;

    if (sourceMeta.type === "Weight") {
      const grams = ingredient.quantity * sourceMeta.baseFactor;
      volumeInMl = grams / density;
    } else {
      const ml = ingredient.quantity * sourceMeta.baseFactor;
      volumeInMl = ml * density;
    }

    const finalVal = volumeInMl / targetMeta.baseFactor;
    return { name: ingredient.name, quantity: finalVal, unit: targetUnit };
  }
}

export class RecipeService {
  private recipes: Recipe[] = [];

  public addRecipe(recipe: Recipe): void {
    this.recipes.push(recipe);
  }

  public scaleRecipe(recipe: Recipe, targetServings: number): Ingredient[] {
    const ratio = targetServings / recipe.baseServings;
    return recipe.ingredients.map(i => ({
      name: i.name,
      quantity: Math.round(i.quantity * ratio * 100) / 100,
      unit: i.unit,
    }));
  }

  public findRecipesByIngredients(availableIngredients: Set<string>, dietaryFilters: Set<DietaryTag>): Recipe[] {
    const lowerAvailable = new Set(Array.from(availableIngredients).map(x => x.toLowerCase()));

    return this.recipes
      .filter(r => Array.from(dietaryFilters).every(tag => r.dietaryTags.has(tag)))
      .map(r => {
        const score = this.getMatchScore(r, lowerAvailable);
        return { recipe: r, score };
      })
      .sort((a, b) => b.score - a.score)
      .map(item => item.recipe);
  }

  private getMatchScore(recipe: Recipe, lowerAvailable: Set<string>): number {
    if (recipe.ingredients.length === 0) return 0;
    const matches = recipe.ingredients.filter(i => lowerAvailable.has(i.name.toLowerCase())).length;
    return matches / recipe.ingredients.length;
  }
}

export function runDemoSimulation() {
  console.log("=== TS FOOD RECIPE APP RUN ===");
  const service = new RecipeService();
  
  const egglessMuffin: Recipe = {
    recipeId: "r100",
    title: "Eggless Muffin",
    baseServings: 2,
    ingredients: [
      { name: "flour", quantity: 1, unit: Unit.CUPS },
      { name: "milk", quantity: 120, unit: Unit.MILLILITERS }
    ],
    instructions: ["Mix", "Bake"],
    dietaryTags: new Set([DietaryTag.VEGETARIAN])
  };
  service.addRecipe(egglessMuffin);

  console.log("Scale recipe to 6 servings:");
  const scaled = service.scaleRecipe(egglessMuffin, 6);
  scaled.forEach(x => console.log("  " + x.quantity + " " + x.unit + " of " + x.name));
  console.log("=== TS RECIPE APP RUN COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
from enum import Enum
from typing import List, Set, Dict, Tuple

class Unit(Enum):
    GRAMS = ("Weight", 1.0)
    KILOGRAMS = ("Weight", 1000.0)
    MILLILITERS = ("Volume", 1.0)
    LITERS = ("Volume", 1000.0)
    CUPS = ("Volume", 240.0)
    TABLESPOON = ("Volume", 15.0)
    TEASPOON = ("Volume", 5.0)

    def __init__(self, unit_type: str, base_factor: float):
        self.unit_type = unit_type
        self.base_factor = base_factor

class DietaryTag(Enum):
    VEGETARIAN = "VEGETARIAN"
    VEGAN = "VEGAN"
    GLUTEN_FREE = "GLUTEN_FREE"
    KETO = "KETO"
    NUT_FREE = "NUT_FREE"

class Ingredient:
    def __init__(self, name: str, quantity: float, unit: Unit):
        self.name = name
        self.quantity = quantity
        self.unit = unit

    def __str__(self):
        return f"{self.quantity} {self.unit.name} of {self.name}"

class Recipe:
    def __init__(self, recipe_id: str, title: str, base_servings: int, ingredients: List[Ingredient], instructions: List[str], dietary_tags: Set[DietaryTag]):
        self.recipe_id = recipe_id
        self.title = title
        self.base_servings = base_servings
        self.ingredients = ingredients
        self.instructions = instructions
        self.dietary_tags = dietary_tags

class UnitConverter:
    _densities: Dict[str, float] = {
        "flour": 0.53,
        "sugar": 0.84,
        "milk": 1.03,
        "water": 1.00
    }

    @staticmethod
    def convert(ingredient: Ingredient, target_unit: Unit) -> Ingredient:
        if ingredient.unit == target_unit:
            return ingredient

        name = ingredient.name.lower()
        val = ingredient.quantity
        source_unit = ingredient.unit

        if source_unit.unit_type == target_unit.unit_type:
            base_value = val * source_unit.base_factor
            target_value = base_value / target_unit.base_factor
            return Ingredient(ingredient.name, target_value, target_unit)

        density = UnitConverter._densities.get(name, 1.0)
        volume_in_ml = 0.0

        if source_unit.unit_type == "Weight":
            grams = val * source_unit.base_factor
            volume_in_ml = grams / density
        else:
            ml = val * source_unit.base_factor
            volume_in_ml = ml * density

        target_value = volume_in_ml / target_unit.base_factor
        return Ingredient(ingredient.name, target_value, target_unit)

class RecipeService:
    def __init__(self):
        self.recipes: List[Recipe] = []

    def add_recipe(self, recipe: Recipe) -> None:
        self.recipes.append(recipe)

    def scale_recipe(self, recipe: Recipe, target_servings: int) -> List[Ingredient]:
        ratio = target_servings / recipe.base_servings
        return [
            Ingredient(i.name, round(i.quantity * ratio, 2), i.unit)
            for i in recipe.ingredients
        ]

    def find_recipes_by_ingredients(self, available_ingredients: Set[str], dietary_filters: Set[DietaryTag]) -> List[Recipe]:
        lower_available = {name.lower() for name in available_ingredients}

        matched_recipes: List[Tuple[Recipe, float]] = []
        for r in self.recipes:
            if not dietary_filters.issubset(r.dietary_tags):
                continue
            
            score = self._get_match_score(r, lower_available)
            matched_recipes.append((r, score))

        matched_recipes.sort(key=lambda x: x[1], reverse=True)
        return [item[0] for item in matched_recipes]

    def _get_match_score(self, recipe: Recipe, lower_available: Set[str]) -> float:
        if not recipe.ingredients:
            return 0.0
        
        matches = sum(1 for i in recipe.ingredients if i.name.lower() in lower_available)
        return matches / len(recipe.ingredients)

if __name__ == "__main__":
    print("=== STARTING PYTHON FOOD RECIPE SIMULATION ===")
    service = RecipeService()
    
    ingredients = [
        Ingredient("flour", 100.0, Unit.GRAMS),
        Ingredient("water", 1.0, Unit.CUPS)
    ]
    r = Recipe("1", "Basic Paste", 2, ingredients, ["Mix"], {DietaryTag.VEGAN})
    service.add_recipe(r)

    ing_conv = UnitConverter.convert(Ingredient("water", 2.0, Unit.CUPS), Unit.MILLILITERS)
    print(f"2 Cups of Water converted to Milliliters: {ing_conv}")
    print("=== SIMULATION RUN COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "59-food-recipe-app",
  quickCard: {
    kind: "lld",
    entities: [
      "RecipeService",
      "Recipe",
      "Ingredient",
      "UnitConverter",
      "Unit",
      "DietaryTag",
    ],
    patterns: [
      { pattern: "Single Responsibility", where: "`UnitConverter` owns unit math while `RecipeService` owns scaling and pantry ranking." },
      { pattern: "Immutable Value Object", where: "`Ingredient` is final and never mutated, so scaling and conversion return fresh instances." },
    ],
    keyIdea: "Route every conversion through one base unit per family. Crossing weight and volume needs the ingredient's density, since weight divided by density gives volume and volume times density gives weight. A cup of flour and a cup of lead differ.",
    hazard: "A big recipe that merely shares staples outranking a small makeable one. `getMatchScore()` divides matched by total ingredients after the dietary filter. `scaleRecipe()` returns fresh `Ingredient` objects, never mutating the shared recipe.",
    extensions: [
      "Add ingredient substitutions, such as a vegan swap, that lift a recipe's match score.",
      "Weight the pantry score by ingredient importance instead of a flat fraction.",
      "Report unknown ingredient densities instead of silently converting with a default.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does UnitConverter route through a base unit instead of storing a conversion for every unit pair?",
        answer: "Each Unit enum entry carries a type and a baseFactor, so convert multiplies by the source factor to reach grams or milliliters and divides by the target factor. Seven units need seven numbers, not a pairwise table. Adding something like OUNCES means one new enum entry with factor 28.35 and no change to UnitConverter. The cost is that the converter is a branch on family, so a unit that is not a clean multiple, like temperature, would not fit and would need its own conversion rule.",
        level: "senior",
      },
      {
        question: "A user converts 1 cup of an ingredient that is not in the density table. What happens and how do you fix it?",
        answer: "convert calls densities.getOrDefault(name, 1.0), so an unknown ingredient silently uses 1 gram per milliliter. One cup of honey would come out as 240 grams when it is really about 340. The failure is a wrong number with no warning. The fix is the third extension on the card. Make the lookup return an Optional or throw an UnknownDensityException, so RecipeService can show a message such as no density for this ingredient. The same family conversions would stay unaffected because they never read the table.",
        level: "senior",
      },
      {
        question: "Two users scale the same Recipe to different servings at the same time. Is anything shared and unsafe?",
        answer: "No. scaleRecipe reads recipe.getIngredients() and builds new Ingredient objects, and Ingredient has only final fields, so nothing is written to the shared Recipe. The Java catalog is a CopyOnWriteArrayList, so a concurrent addRecipe never breaks a running findRecipesByIngredients stream, which sees a snapshot. The one weak spot is that Recipe holds the caller's ingredients list as given, so a caller who later mutates that list would change the stored recipe. Copying with List.copyOf in the constructor closes it.",
        level: "senior",
      },
      {
        question: "How would you test the ranking in findRecipesByIngredients, including ties and the dietary filter?",
        answer: "Build small Recipe fixtures with known ingredient lists and assert the order directly. A two ingredient recipe with both in the pantry must beat a ten ingredient recipe with three matches, which proves matched over total beats raw overlap. Add one recipe missing a required DietaryTag and assert it never appears. For ties, assert insertion order, because the Java sorted call is stable and the demo relies on it. Test an empty ingredient list, which getMatchScore scores as 0.0, and an empty filter set, which keeps every recipe.",
        level: "senior",
      },
      {
        question: "Rounding in scaleRecipe uses two decimals. Where does that go wrong and what would you change?",
        answer: "roundToSensibleFraction does Math.round(value * 100) divided by 100. Scaling 0.25 teaspoon down to one serving out of eight gives 0.03, and a tiny amount can round to 0.0, which silently drops an ingredient from the plan. Two decimals also prints 0.33 cups, not one third. I would keep full precision in the stored result and format only at display time, using a fraction formatter per Unit, so the rounding policy lives in one place. The cost is a presentation layer that now needs to know cooking friendly steps like quarters.",
        level: "staff",
      },
      {
        question: "The catalog grows to a million recipes and the pantry search is slow. What breaks and what do you build?",
        answer: "findRecipesByIngredients streams every recipe in the list, computes getMatchScore for each, and sorts them all, so cost is the full catalog per query and it lowercases every ingredient name each time. I would build an inverted index from lowercase ingredient name to recipe ids, plus a dietary tag index, and score only recipes that share at least one pantry item. Then take the top K with a heap, not a full sort. The cost is keeping the indexes in step on addRecipe, and CopyOnWriteArrayList stops being a good write path.",
        level: "staff",
      },
      {
        question: "Why is the density table a static map inside UnitConverter and not injected, and when does that hurt?",
        answer: "A static final map filled in a static block is the simplest thing that works for four ingredients, and convert stays a pure static function that is easy to call. It hurts when densities must come from a database, differ per region or be edited by admins. You cannot swap the table in a test and you cannot extend it without a deploy. I would turn UnitConverter into an instance that takes a DensityProvider interface, with the static map as one implementation. RecipeService then receives it through its constructor.",
        level: "staff",
      },
    ],
  },
  title: "Food Recipe App",
  order: 59,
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
              <li><strong>Ingredient Density Unit Conversion</strong>: Converts between volume and weight using a per-ingredient density table (sugar, flour, milk, and water) with a default density of 1.0 for unknown ingredients.</li>
              <li><strong>Dynamic Servings Scaling Engine</strong>: Adjusts raw volume metrics based on target-to-base ratio and performs decimal fraction formatting.</li>
              <li><strong>Dietary Tag Classification Matching</strong>: Keeps only recipes that carry every requested dietary tag (for example Vegetarian, Vegan, or Gluten-Free).</li>
              <li><strong>Ingredient Overlap Recommendation Scoring</strong>: Analyzes a user's local pantry list to sort matching recipes by matching ratios.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Direct Grocery Order Delivery Integrations</strong>: Ignores external merchant APIs, payment checkouts, and routing logistics.</li>
              <li><strong>Active Recipe Social Sharing Boards</strong>: Excludes live user forums, comment systems, or photo attachment storage grids.</li>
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
          <p>The service owns recipes, scales their ingredients, and ranks them against a pantry. Each recipe is a bag of typed ingredients, and the converter bridges weight and volume using an ingredient density table. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Food Recipe App  ·  UML Class Diagram
================================================================================================================

  ┌──────────────────────────────────────────────────────────────┐
  │                        RecipeService                         │
  ├──────────────────────────────────────────────────────────────┤
  │ - recipes: List<Recipe>                                      │
  ├──────────────────────────────────────────────────────────────┤
  │ + scaleRecipe(recipe, servings)                              │
  │ + findRecipesByIngredients(pantry, tags)  «AHA match score»  │
  │ - getMatchScore(recipe, pantry)                              │
  └─────────────────┬────────────────────────────────────────────┘
                    │
                    ┼
                    │ owns & ranks
                    ▼
  ┌──────────────────────────────────┐      ┌──────────────────────────────────────────────────────────┐      ┌──────────────────────┐
  │              Recipe              │      │                         «static»                         │      │        «enum»        │
  ├──────────────────────────────────┤      │                      UnitConverter                       │      │         Unit         │
  │ - recipeId, title: String        │      ├──────────────────────────────────────────────────────────┤      ├──────────────────────┤
  │ - baseServings: int              │      │ - densities: Map<String, Double>                         │      │ type: Weight|Volume  │
  │ - ingredients: List<Ingredient>  │      ├──────────────────────────────────────────────────────────┤      │ baseFactor: double   │
  │ - dietaryTags: Set<DietaryTag>   │      │ + convert(ingredient, targetUnit)  «AHA density bridge»  │      └──────────────────────┘
  └─────────────────┬────────────────┘      └──────────────────────────────────────────────────────────┘
                    │ contains
                    ▼
         ┌─────────────────────┐
         │     Ingredient      │
         ├─────────────────────┤
         │ - name: String      │
         │ - quantity: double  │
         │ - unit: Unit        │
         └─────────────────────┘

  Recipe ── contains ──▶ Ingredient ── typed with ──▶ Unit
  UnitConverter ── reads ──▶ Unit.baseFactor  +  densities[name] (cross-family bridge)

  AHA: same-family convert is a pure ratio via a base unit; CROSS-family needs DENSITY (weight/density
  = volume, volume*density = weight). Pantry ranking filters by dietary tags then scores by MATCHED/TOTAL
  ingredients so a small makeable recipe outranks a big one that merely shares staples.

  Legend:   ──▶ owns/contains/typed    «static» stateless converter    «enum» Unit metadata
`} />
          <ul>
            <li><strong>Ingredient</strong>: Encapsulates quantity, a typed <code>Unit</code>, and a name reference.</li>
            <li><strong>Density-aware conversion</strong>: <code>UnitConverter</code> uses an ingredient density table to cross between weight and volume families.</li>
            <li><strong>Service as coordinator</strong>: <code>RecipeService</code> handles scaling and pantry ranking without touching individual unit math.</li>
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
            <li><strong>Single Responsibility Principle</strong>: <code>UnitConverter</code> holds only unit and density math, while <code>RecipeService</code> holds scaling and pantry ranking.</li>
            <li><strong>Immutable Value Object</strong>: <code>Ingredient</code> has final fields in Java, and scaling and conversion always return new instances instead of editing the stored recipe.</li>
            <li><strong>Table-driven design</strong>: Each <code>Unit</code> carries its family and base factor, so adding a unit means adding one enum entry rather than a new conversion rule. The converter itself is a plain branch on family and not a Strategy hierarchy.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Density Conversion & Pantry Match Scoring",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two computations carry this app: converting between units that do not share a dimension, and ranking recipes by how well they fit what a user already owns.</p>
          <h3>Converting Across Dimensions Needs Density</h3>
          <p>Within one family the conversion is a pure ratio: normalize the source to a base unit, then divide into the target. Cross-family is the interesting case because a cup of flour and a cup of lead do not weigh the same. The aha moment is that density is the bridge: weight divided by density gives volume, and volume multiplied by density gives weight. Routing every conversion through a single base unit per family means adding a new unit only requires one factor, never a new pairwise rule.</p>
          <h3>Scaling Is A Single Ratio</h3>
          <p>Serving size scaling multiplies every quantity by target over base servings and rounds to a sensible fraction. Returning fresh ingredient objects rather than mutating the recipe keeps the original definition reusable and makes the operation safe to run concurrently.</p>
          <h3>Pantry Matching As A Normalized Score</h3>
          <p>To recommend recipes, the engine first filters out any recipe missing a required dietary tag, then scores the rest by the fraction of ingredients the user already has. Normalizing by ingredient count is the key idea: it prevents a large recipe that happens to share many staples from outranking a small recipe the user can make right now, so the ranking rewards completeness rather than raw overlap.</p>
          <ol>
            <li>Same family: normalize to base unit, then divide into target.</li>
            <li>Cross family: use density to move between weight and volume.</li>
            <li>Scale by target over base servings into fresh ingredient objects.</li>
            <li>Filter by dietary tags, then rank by matched fraction of ingredients.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Serving Adjustments & Conversion Workflows</h3>
          <ol>
            <li><strong>Cross-Family Weight/Volume Conversion</strong>:
              <ol type="a">
                <li>Identify if source and target units reside in different classifications.</li>
                <li>Fetch density factor assigned to the unique matching ingredient keyword name.</li>
                <li>Divide source weight by density to obtain milliliters, or multiply volume by density to output grams.</li>
                <li>Calculate target metric ratios and round to appropriate decimals.</li>
              </ol>
            </li>
            <li><strong>Pantry Match Ranking</strong>:
              <ol type="a">
                <li>Acquire the catalog list of available pantry ingredients from user profiles.</li>
                <li>Examine total ingredients required within the target recipe.</li>
                <li>Compute the ratio of matches to total dependencies, and sort options in descending ranking order.</li>
              </ol>
            </li>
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
            Implementing responsive recipe browsing under high volume user operations:
          </p>
          <ul>
            <li><strong>Stateless Search Calculations</strong>: Pantry filtering and scoring are side-effect-free calculations. The Java catalog is a <code>CopyOnWriteArrayList</code> so concurrent reads and adds are safe, while the TypeScript and Python blueprints use a plain list and assume a single thread.</li>
            <li><strong>Immutable Scaling Contexts</strong>: Serving-size scaling and unit conversion create new ingredient objects instead of mutating the stored recipe.</li>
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
          <p>Production reference implementations demonstrating ingredient density translations and recipe scaling in Java, TypeScript, and Python.</p>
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
          <p>A recipe app blends unit conversion, filtering, and ranked search, so it connects to other catalog and scoring designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/52-news-feed-ranker" className="content-internal-link">News Feed Ranker</Link> shares filter-then-score-then-sort ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/57-email-client" className="content-internal-link">Email Client</Link> shares tag filtering and relevance ordering.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/45-tinder-swipe-engine" className="content-internal-link">Tinder Swipe Engine</Link> shares attribute-based candidate ranking.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps unit math apart from recipe ranking.</li>
          </ul>
        </div>
      ),
    },
  ],
};
