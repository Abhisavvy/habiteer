/**
 * Entry point for the recipe Edge Function bundle
 * (supabase/functions/_shared/recipes.js). Exports only what the Deno wrapper uses.
 */
export { handleRecipe } from "./handler";
export type { RecipeDeps, RecipeResponse } from "./handler";
export { geminiModel, ModelBusyError, ModelError } from "./gemini";
export { RECIPE_DAILY_CAP } from "./constants";
export { corsHeaders, parseOrigins, preflightStatus } from "./cors";
