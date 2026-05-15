export const title = "Food Recipe App";
export const summary = "Design a recipe management app supporting recipe creation with structured ingredients, unit conversion, dietary filter search, and serving-size scaling.";
export const category = "Lifestyle";
export const difficulty = 2;
export const keyFocus = "Unit Conversion, Filtering";
export const content = `# Food Recipe App

## Problem statement

Design a recipe management app supporting recipe creation with structured ingredients, unit conversion, dietary filter search, and serving-size scaling.

## Core entities

- \`Recipe\` with title, servings, \`List<Ingredient>\`, instructions, tags, \`DietaryInfo\`
- \`Ingredient\` with name, quantity, \`Unit\` (grams, cups, tbsp, etc.)
- \`UnitConverter\` converting between unit families (volume, weight) using conversion factors
- \`RecipeScaler\` multiplying ingredient quantities by \`targetServings / baseServings\`
- \`SearchService\` filtering recipes by dietary tags and available ingredients

## Key design decisions

- **Strategy** for unit conversion: each unit family (metric/imperial) has a conversion table
- Ingredient search: "what can I cook with {ingredients}?" — compute overlap score between pantry and recipe ingredients
- Dietary filtering: tags like VEGAN, GLUTEN_FREE stored as a \`Set<DietaryTag>\` per recipe

## Critical interview points

- Fractional quantities: \`0.333... cups\` rounds to nearest sensible fraction for display
- Cross-family conversion: cups to grams is ingredient-dependent (flour ≠ sugar density) — needs a density table
- Substitution: suggest ingredient substitutions when a required ingredient is unavailable

## Interview checklist

1. Model \`Ingredient\` with quantity and \`Unit\`
2. Implement unit conversion within a family (ml ↔ cups)
3. Scale recipe by serving factor, rounding quantities
4. Filter recipes by dietary tags and available-ingredient overlap
5. Display fractional quantities as human-readable fractions`;
