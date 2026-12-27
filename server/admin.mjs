import { z } from "zod";
import { one, all } from "./db.mjs";
import {
  schema,
  text,
  uuid,
  qty,
  date,
  id,
  must,
  HttpError,
} from "./validation.mjs";

export function installAdminRoutes(router, db) {
  const actor = (r) => r.actor.id;
  const audit = (c, r, verb, entity, entityId) =>
    all(
      c,
      "INSERT INTO audit_logs(actor_id,event_type,entity_type,entity_id) VALUES($1,$2,$3,$4)",
      [actor(r), "admin_" + verb, entity, entityId],
    );
  const admin = (handler) => async (r, res) =>
    res.json(
      await db.tx(async (c) => {
        await all(c, "SELECT require_global_admin($1)", [actor(r)]);
        return handler(c, r);
      }),
    );
  router.get(
    "/admin/catalog",
    admin(async (c, r) => ({
      categories: await all(c, "SELECT * FROM categories ORDER BY name"),
      units: await all(
        c,
        "SELECT id,symbol,dimension,factor_to_base FROM units WHERE active ORDER BY symbol",
      ),
      foods: await all(
        c,
        "SELECT id,name,category_id,base_unit_id,active FROM foods WHERE space_id IS NULL ORDER BY name",
      ),
      recipes: await all(
        c,
        "SELECT id,name,base_servings,cook_minutes,source,validation_status FROM recipes WHERE visibility='public' AND space_id IS NULL ORDER BY name",
      ),
      guidelines: await all(
        c,
        "SELECT g.*,f.name AS food_name FROM storage_guidelines g JOIN foods f ON f.id=g.food_id WHERE f.space_id IS NULL ORDER BY f.name,g.id",
      ),
    })),
  );
  router.post(
    "/admin/categories",
    admin(async (c, r) => {
      const b = schema(r, z.object({ name: text(100) }));
      const result = await one(
        c,
        "INSERT INTO categories(name) VALUES($1) RETURNING id,name",
        [b.name],
      );
      await audit(c, r, "create", "category", result.id);
      return result;
    }),
  );
  router.patch(
    "/admin/categories/:id",
    admin(async (c, r) => {
      const b = schema(r, z.object({ name: text(100), active: z.boolean() }));
      const result = must(
        await one(
          c,
          "UPDATE categories SET name=$2,active=$3 WHERE id=$1 RETURNING id,name,active",
          [id(r), b.name, b.active],
        ),
      );
      await audit(c, r, "update", "category", result.id);
      return result;
    }),
  );
  router.post(
    "/admin/foods",
    admin(async (c, r) => {
      const b = schema(
        r,
        z.object({ name: text(150), category_id: uuid, base_unit_id: uuid }),
      );
      must(
        await one(c, "SELECT id FROM categories WHERE id=$1 AND active", [
          b.category_id,
        ]),
        422,
        "Nhóm không hợp lệ.",
      );
      const result = await one(
        c,
        "INSERT INTO foods(category_id,base_unit_id,name,created_by) VALUES($1,$2,$3,$4) RETURNING id,name",
        [b.category_id, b.base_unit_id, b.name, actor(r)],
      );
      await audit(c, r, "create", "food", result.id);
      return result;
    }),
  );
  router.patch(
    "/admin/foods/:id",
    admin(async (c, r) => {
      const b = schema(
        r,
        z.object({ name: text(150), category_id: uuid, active: z.boolean() }),
      );
      const food = id(r);
      must(
        await one(c, "SELECT id FROM foods WHERE id=$1 AND space_id IS NULL", [
          food,
        ]),
      );
      must(
        await one(c, "SELECT id FROM categories WHERE id=$1", [b.category_id]),
        422,
        "Nhóm không hợp lệ.",
      );
      if (!b.active) {
        const used = await one(
          c,
          "SELECT 1 AS used WHERE EXISTS(SELECT 1 FROM inventory_lots WHERE food_id=$1 AND remaining_qty>0) OR EXISTS(SELECT 1 FROM recipe_ingredients WHERE food_id=$1) OR EXISTS(SELECT 1 FROM meal_entry_ingredients WHERE food_id=$1) OR EXISTS(SELECT 1 FROM shopping_items WHERE food_id=$1 AND imported_at IS NULL) OR EXISTS(SELECT 1 FROM intake_lines WHERE food_id=$1)",
          [food],
        );
        if (used)
          throw new HttpError(
            409,
            "Không thể ẩn thực phẩm còn liên kết nghiệp vụ.",
          );
      }
      const result = must(
        await one(
          c,
          "UPDATE foods SET name=$2,category_id=$3,active=$4 WHERE id=$1 AND space_id IS NULL RETURNING id,name,active",
          [food, b.name, b.category_id, b.active],
        ),
      );
      await audit(c, r, "update", "food", food);
      return result;
    }),
  );
  const recipeZ = z.object({
    name: text(200),
    base_servings: qty,
    cook_minutes: z.coerce.number().int().positive().max(1440),
    ingredients: z
      .array(
        z.object({
          food_id: uuid,
          quantity_base: qty,
          optional: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(50),
    steps: z.array(text(1500)).min(1).max(50),
  });
  async function saveRecipe(c, r, b, recipe) {
    if (recipe) {
      must(
        await one(
          c,
          "SELECT id FROM recipes WHERE id=$1 AND visibility='public' AND space_id IS NULL",
          [recipe],
        ),
      );
      await all(
        c,
        "UPDATE recipes SET name=$2,base_servings=$3,cook_minutes=$4,validation_status='draft',updated_at=now() WHERE id=$1",
        [recipe, b.name, b.base_servings, b.cook_minutes],
      );
      await all(c, "DELETE FROM recipe_ingredients WHERE recipe_id=$1", [
        recipe,
      ]);
      await all(c, "DELETE FROM recipe_steps WHERE recipe_id=$1", [recipe]);
    } else {
      recipe = (
        await one(
          c,
          "INSERT INTO recipes(created_by,name,visibility,source,validation_status,base_servings,cook_minutes) VALUES($1,$2,'public','user','draft',$3,$4) RETURNING id",
          [actor(r), b.name, b.base_servings, b.cook_minutes],
        )
      ).id;
    }
    for (const i of b.ingredients) {
      must(
        await one(
          c,
          "SELECT id FROM foods WHERE id=$1 AND space_id IS NULL AND active",
          [i.food_id],
        ),
        422,
        "Công thức chung chỉ dùng thực phẩm chung đang hoạt động.",
      );
      await all(
        c,
        "INSERT INTO recipe_ingredients(recipe_id,food_id,quantity_base,optional) VALUES($1,$2,$3,$4)",
        [recipe, i.food_id, i.quantity_base, i.optional],
      );
    }
    for (const [n, step] of b.steps.entries())
      await all(
        c,
        "INSERT INTO recipe_steps(recipe_id,step_no,instruction) VALUES($1,$2,$3)",
        [recipe, n + 1, step],
      );
    await all(
      c,
      "UPDATE recipes SET validation_status='validated' WHERE id=$1",
      [recipe],
    );
    await audit(c, r, "publish", "recipe", recipe);
    return { id: recipe };
  }
  router.get(
    "/admin/recipes/:id",
    admin(async (c, r) => {
      const recipe = must(
        await one(
          c,
          "SELECT * FROM recipes WHERE id=$1 AND visibility='public' AND space_id IS NULL",
          [id(r)],
        ),
      );
      return {
        recipe,
        ingredients: await all(
          c,
          "SELECT * FROM recipe_ingredients WHERE recipe_id=$1",
          [recipe.id],
        ),
        steps: await all(
          c,
          "SELECT * FROM recipe_steps WHERE recipe_id=$1 ORDER BY step_no",
          [recipe.id],
        ),
      };
    }),
  );
  router.post(
    "/admin/recipes",
    admin((c, r) => saveRecipe(c, r, schema(r, recipeZ), null)),
  );
  router.put(
    "/admin/recipes/:id",
    admin((c, r) => saveRecipe(c, r, schema(r, recipeZ), id(r))),
  );
  router.patch(
    "/admin/recipes/:id/status",
    admin(async (c, r) => {
      const b = schema(
        r,
        z.object({
          validation_status: z.enum(["draft", "validated", "rejected"]),
        }),
      );
      const result = must(
        await one(
          c,
          "UPDATE recipes SET validation_status=$2,updated_at=now() WHERE id=$1 AND space_id IS NULL AND visibility='public' RETURNING id,validation_status",
          [id(r), b.validation_status],
        ),
      );
      await audit(c, r, "status", "recipe", result.id);
      return result;
    }),
  );
  router.post(
    "/admin/storage-guidelines",
    admin(async (c, r) => {
      const b = schema(
        r,
        z.object({
          food_id: uuid,
          storage_type: z.enum(["pantry", "refrigerated", "frozen", "other"]),
          preparation_state: text(150),
          duration_days: z.coerce.number().int().positive().max(3650),
          source_title: text(300),
          source_url: z
            .string()
            .url()
            .max(1000)
            .refine((s) => s.startsWith("https://")),
          accessed_on: date,
          notes: text(1500),
        }),
      );
      must(
        await one(
          c,
          "SELECT id FROM foods WHERE id=$1 AND space_id IS NULL AND active",
          [b.food_id],
        ),
        422,
        "Chỉ dùng thực phẩm chung.",
      );
      const result = await one(
        c,
        "INSERT INTO storage_guidelines(food_id,storage_type,preparation_state,duration_days,source_title,source_url,accessed_on,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
        [
          b.food_id,
          b.storage_type,
          b.preparation_state,
          b.duration_days,
          b.source_title,
          b.source_url,
          b.accessed_on,
          b.notes,
        ],
      );
      await audit(c, r, "create", "storage_guideline", result.id);
      return result;
    }),
  );
  router.patch(
    "/admin/storage-guidelines/:id",
    admin(async (c, r) => {
      const b = schema(r, z.object({ active: z.boolean() }));
      const result = must(
        await one(
          c,
          "UPDATE storage_guidelines SET active=$2 WHERE id=$1 AND EXISTS(SELECT 1 FROM foods f WHERE f.id=storage_guidelines.food_id AND f.space_id IS NULL) RETURNING id,active",
          [id(r), b.active],
        ),
      );
      await audit(c, r, "status", "storage_guideline", result.id);
      return result;
    }),
  );
}
