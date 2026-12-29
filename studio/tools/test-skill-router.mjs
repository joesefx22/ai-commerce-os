#!/usr/bin/env node
/**
 * test-skill-router.mjs
 *
 * Deterministic verification smoke test for Phase 2 Dynamic Brand-Aware Skill Router
 * AND Phase 3 Central Brand Registry & Multi-Tenant Client Isolation:
 * - Loads TypeScript modules directly from apps/core-api/src/lib/brands/ and lib/ai/skills/
 * - Verifies BRAND_REGISTRY resolves both ace-gear & am-elixir with distinct themes, folders,
 *   hashtags, store URL env vars, defaultAdsSpyKeyword, and inventorySource
 * - Verifies font fallback chain (custom AM_ELIXIR_FONT -> Cairo-Bold.ttf -> Arial)
 * - Verifies zero Ace Gear / padel / tennis / 6,000 leakage across am-elixir skills, brand defaults,
 *   examples, brandProfileCatalog, comment replies, and DM templates
 * - Verifies every distilled skill <= 400 words (and Tier-1 skills within 250-380 target band)
 * - Verifies every SkillIntent composed prompt <= 900 words and injects 1-2 skills
 * - Verifies CS skills remain registered and buildSystemPromptForIntent stays intact
 * - Verifies getSkillRouterSummary() stays Telegram-safe (< 4000 chars, zero ** or # markdown)
 * - Verifies StudioReelV3.tsx has zero hardcoded "6,000" string and supports Amiri + Cairo
 * - Verifies studio/sql/004_brand_context.sql enforces idempotency + strict RLS + schema reload
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";

const ROOT = process.cwd();
const CORE_API_DIR = path.join(ROOT, "apps", "core-api");
const CORE_SRC_DIR = path.join(CORE_API_DIR, "src");
const SKILLS_DIR = path.join(CORE_SRC_DIR, "lib", "ai", "skills");
const BRANDS_DIR = path.join(CORE_SRC_DIR, "lib", "brands");

const requireFromCore = createRequire(path.join(CORE_API_DIR, "package.json"));
const ts = requireFromCore("typescript");

function createTsLoader() {
  const cache = new Map();

  function loadTsModule(filePath) {
    const resolved = fs.existsSync(filePath)
      ? filePath
      : fs.existsSync(`${filePath}.ts`)
        ? `${filePath}.ts`
        : path.join(filePath, "index.ts");

    const abs = path.resolve(resolved);
    if (cache.has(abs)) return cache.get(abs).exports;

    const source = fs.readFileSync(abs, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: abs,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    const mod = { exports: {} };
    cache.set(abs, mod);

    const localRequire = (specifier) => {
      if (specifier.startsWith("@/")) {
        return loadTsModule(path.join(CORE_SRC_DIR, specifier.slice(2)));
      }
      if (specifier.startsWith(".")) {
        return loadTsModule(path.resolve(path.dirname(abs), specifier));
      }
      return requireFromCore(specifier);
    };

    const wrapped = `(function(exports, require, module, __filename, __dirname) {\n${outputText}\n})`;
    const fn = vm.runInThisContext(wrapped, { filename: abs });
    fn(mod.exports, localRequire, mod, abs, path.dirname(abs));
    return mod.exports;
  }

  return loadTsModule;
}

const loadTs = createTsLoader();
const brandRegistry = loadTs(path.join(BRANDS_DIR, "registry.ts"));
const skillsIndex = loadTs(path.join(SKILLS_DIR, "index.ts"));

const {
  BRAND_REGISTRY,
  DEFAULT_CLIENT_ID,
  buildBrandUtmUrl,
  getBrandCloudinaryFont,
  getBrandConfig,
  getBrandFontFallbackChain,
  isValidBrandId,
  listBrands,
  toBrandPromptContext,
} = brandRegistry;

const {
  ACE_GEAR_DEFAULT_CONTEXT,
  AM_ELIXIR_DEFAULT_CONTEXT,
  GROWTH_SKILL_IDS,
  INTENT_SKILL_MAP,
  SKILL_REGISTRY,
  buildSystemPromptForIntent,
  composeSkillPrompt,
  countWords,
  getDefaultBrandContext,
  getSkillRouterSummary,
} = skillsIndex;

const TIER1_NEW_SKILLS = [
  "hook-architect",
  "humanizer-copy",
  "competitive-intel",
  "paid-social-strategist",
  "offers-and-pricing",
  "ecommerce-cro",
];

const FORBIDDEN_IN_AM_ELIXIR = [
  /ace\s*gear/i,
  /إيس\s*جير/i,
  /بادل/i,
  /padel/i,
  /تنس/i,
  /tennis/i,
  /مضرب/i,
  /6,000/,
  /6000/,
];

let failures = 0;
function check(label, fn) {
  try {
    fn();
    console.log(`PASS  ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL  ${label}\n      ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("=== Phase 2 + Phase 3 Multi-Tenant Brand Registry & Skill Router Verification ===\n");

// 1) Check no runtime file under skills/ or brands/ references .agents/skills or has mojibake
check("Zero runtime imports/reads of .agents/skills and valid UTF-8", () => {
  for (const dir of [SKILLS_DIR, BRANDS_DIR]) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts"));
    for (const file of files) {
      const content = fs.readFileSync(path.join(dir, file), "utf8");
      assert.ok(
        !content.includes(".agents/skills") && !content.includes(".agents\\skills"),
        `${file} references .agents/skills`
      );
      assert.ok(!content.includes("\uFFFD"), `${file} contains UTF-8 replacement mojibake`);
    }
  }
});

// 2) Phase 3 Central Brand Registry checks
console.log("\n-- Phase 3 Central Brand Registry & Isolation --");
check("BRAND_REGISTRY resolves ace-gear & am-elixir with distinct themes, folders, hashtags, and inventorySource", () => {
  const brands = listBrands();
  assert.ok(brands.length >= 2, `Expected at least 2 brands, got ${brands.length}`);
  assert.equal(DEFAULT_CLIENT_ID, "ace-gear");
  assert.equal(isValidBrandId("ace-gear"), true);
  assert.equal(isValidBrandId("am-elixir"), true);
  assert.equal(isValidBrandId("unknown-brand"), false);

  const ace = getBrandConfig("ace-gear");
  const elixir = getBrandConfig("am-elixir");
  assert.equal(getBrandConfig("unknown-brand").id, "ace-gear");
  assert.equal(BRAND_REGISTRY["ace-gear"].id, "ace-gear");
  assert.equal(BRAND_REGISTRY["am-elixir"].id, "am-elixir");

  // Distinct inventorySource
  assert.equal(ace.inventorySource, "supabase_ops");
  assert.equal(elixir.inventorySource, "brand_profile");

  // Distinct visual themes
  assert.equal(ace.theme.primaryHex, "00B8FF");
  assert.equal(ace.theme.bgHex, "05080F");
  assert.equal(ace.theme.textHex, "F8FAFC");
  assert.equal(ace.theme.watermarkWord, "PRO GUIDE");
  assert.equal(ace.theme.cloudinaryFont, "Cairo-Bold.ttf");

  assert.equal(elixir.theme.primaryHex, "D4AF37");
  assert.equal(elixir.theme.bgHex, "090705");
  assert.equal(elixir.theme.textHex, "FAF6EE");
  assert.equal(elixir.theme.watermarkWord, "LUXURY");
  assert.equal(elixir.theme.cloudinaryFont, "Cairo-Bold.ttf");

  assert.notEqual(ace.theme.primaryHex, elixir.theme.primaryHex);
  assert.notEqual(ace.cloudinaryFolder, elixir.cloudinaryFolder);
  assert.equal(ace.cloudinaryFolder, "ace-gear");
  assert.equal(elixir.cloudinaryFolder, "am-elixir");

  // Distinct hashtags & default ads spy keyword
  assert.notDeepEqual(ace.defaultHashtags, elixir.defaultHashtags);
  assert.equal(ace.defaultAdsSpyKeyword, "بادل");
  assert.equal(elixir.defaultAdsSpyKeyword, "عطور");

  // Distinct store URL env vars & zero cross-leakage in UTM builder
  assert.equal(ace.storeUrlEnvVar, "ACE_GEAR_STORE_URL");
  assert.equal(elixir.storeUrlEnvVar, "AM_ELIXIR_STORE_URL");

  const prevAceUrl = process.env.ACE_GEAR_STORE_URL;
  const prevElixirUrl = process.env.AM_ELIXIR_STORE_URL;
  try {
    process.env.ACE_GEAR_STORE_URL = "https://ace-gear.example.com/";
    delete process.env.AM_ELIXIR_STORE_URL;
    assert.ok(buildBrandUtmUrl(ace, "test").startsWith("https://ace-gear.example.com?utm_source=social"));
    assert.equal(buildBrandUtmUrl(elixir, "test"), "", "am-elixir must NOT inherit ACE_GEAR_STORE_URL");

    process.env.AM_ELIXIR_STORE_URL = "https://am-elixir.example.com/";
    assert.ok(buildBrandUtmUrl(elixir, "test").startsWith("https://am-elixir.example.com?utm_source=social"));
  } finally {
    if (prevAceUrl === undefined) delete process.env.ACE_GEAR_STORE_URL;
    else process.env.ACE_GEAR_STORE_URL = prevAceUrl;
    if (prevElixirUrl === undefined) delete process.env.AM_ELIXIR_STORE_URL;
    else process.env.AM_ELIXIR_STORE_URL = prevElixirUrl;
  }

  // Font override + safe fallback chain (font -> Cairo-Bold.ttf -> Arial)
  const prevAmFont = process.env.AM_ELIXIR_FONT;
  const prevSharedFont = process.env.CLOUDINARY_ARABIC_FONT;
  try {
    delete process.env.AM_ELIXIR_FONT;
    delete process.env.CLOUDINARY_ARABIC_FONT;
    assert.equal(getBrandCloudinaryFont(elixir), "Cairo-Bold.ttf");
    assert.deepEqual(getBrandFontFallbackChain(elixir), ["Cairo-Bold.ttf", "Arial"]);

    process.env.AM_ELIXIR_FONT = "Amiri-Bold.ttf";
    assert.equal(getBrandCloudinaryFont(elixir), "Amiri-Bold.ttf");
    assert.deepEqual(getBrandFontFallbackChain(elixir), [
      "Amiri-Bold.ttf",
      "Cairo-Bold.ttf",
      "Arial",
    ]);
  } finally {
    if (prevAmFont === undefined) delete process.env.AM_ELIXIR_FONT;
    else process.env.AM_ELIXIR_FONT = prevAmFont;
    if (prevSharedFont === undefined) delete process.env.CLOUDINARY_ARABIC_FONT;
    else process.env.CLOUDINARY_ARABIC_FONT = prevSharedFont;
  }
});

check("Zero Ace Gear / padel / tennis / 6,000 leakage across am-elixir defaults, DM templates, replies & catalog", () => {
  const elixir = getBrandConfig("am-elixir");
  const elixirCtx = getDefaultBrandContext("am-elixir");
  assert.deepEqual(elixirCtx, toBrandPromptContext(elixir));

  const serializedBrandSurface = JSON.stringify({
    brand: elixir,
    context: elixirCtx,
  });

  for (const pattern of FORBIDDEN_IN_AM_ELIXIR) {
    assert.ok(
      !pattern.test(serializedBrandSurface),
      `am-elixir brand config/DM/examples/catalog leaked forbidden pattern ${pattern}`
    );
  }
  const elixirSummary = getSkillRouterSummary(elixirCtx);
  assert.ok(elixirSummary.includes("A&M Elixir"), "am-elixir /skills summary must show A&M Elixir");
  assert.ok(!/ace\s*gear|إيس\s*جير|6,000/i.test(elixirSummary), "am-elixir /skills summary leaked Ace Gear");
  assert.ok(elixir.commentAutomation.priceReplies.length >= 2, "am-elixir needs priceReplies");
  assert.ok(elixir.commentAutomation.objectionReplies.length >= 2, "am-elixir needs objectionReplies");
  assert.ok(elixir.commentAutomation.privateDmTemplate.includes("A&M Elixir"), "am-elixir DM must name A&M Elixir");
  assert.ok(elixir.brandProfileCatalog?.pillars?.length >= 3, "am-elixir needs brandProfileCatalog pillars");
});

check("Video engine StudioReelV3.tsx removes hardcoded 6,000 shipping and supports Cairo + Amiri", () => {
  const reelPath = path.join(ROOT, "apps", "video-engine", "src", "v3", "StudioReelV3.tsx");
  const content = fs.readFileSync(reelPath, "utf8");
  assert.ok(!content.includes("6,000"), "StudioReelV3.tsx still contains hardcoded 6,000");
  assert.ok(content.includes("Amiri"), "StudioReelV3.tsx missing Amiri font support");
  assert.ok(content.includes("Cairo"), "StudioReelV3.tsx missing Cairo font support");
  assert.ok(!content.includes("\uFFFD"), "StudioReelV3.tsx contains mojibake");
});

check("SQL migration studio/sql/004_brand_context.sql enforces idempotency, strict RLS & schema reload", () => {
  const sqlPath = path.join(ROOT, "studio", "sql", "004_brand_context.sql");
  const sql = fs.readFileSync(sqlPath, "utf8").toLowerCase();
  assert.ok(sql.includes("create table if not exists public.ops_admin_preferences"));
  assert.ok(sql.includes("enable row level security"));
  assert.ok(sql.includes("revoke all on table public.ops_admin_preferences from public, anon, authenticated"));
  assert.ok(sql.includes("grant all on table public.ops_admin_preferences to service_role"));
  assert.ok(sql.includes("notify pgrst, 'reload schema'"));
});

// 3) Check each distilled growth skill word budget & brand rendering
console.log("\n-- Distilled Growth Skills Word Budgets --");
for (const id of GROWTH_SKILL_IDS) {
  const def = SKILL_REGISTRY[id];
  const aceText = def.build(ACE_GEAR_DEFAULT_CONTEXT);
  const elixirText = def.build(AM_ELIXIR_DEFAULT_CONTEXT);
  const aceWords = countWords(aceText);
  const elixirWords = countWords(elixirText);
  const isNewTier1 = TIER1_NEW_SKILLS.includes(id);

  check(
    `Skill "${id}" word budget (ace=${aceWords}w, elixir=${elixirWords}w, max=400w)`,
    () => {
      assert.ok(aceWords <= 400, `${id} (ace-gear) exceeded 400 words: ${aceWords}`);
      assert.ok(elixirWords <= 400, `${id} (am-elixir) exceeded 400 words: ${elixirWords}`);
      if (isNewTier1) {
        assert.ok(
          aceWords >= 250 && aceWords <= 380,
          `${id} (ace-gear) outside 250-380 target range: ${aceWords}`
        );
        assert.ok(
          elixirWords >= 250 && elixirWords <= 380,
          `${id} (am-elixir) outside 250-380 target range: ${elixirWords}`
        );
      }
      assert.ok(aceText.includes("Ace Gear Store"), `${id} missing Ace Gear brandName`);
      assert.ok(elixirText.includes("A&M Elixir"), `${id} missing A&M Elixir brandName`);
      assert.ok(!aceText.includes("\uFFFD") && !elixirText.includes("\uFFFD"), `${id} mojibake detected`);
    }
  );

  check(`Skill "${id}" brand isolation (am-elixir has zero Ace Gear/padel/tennis/6,000)`, () => {
    for (const pattern of FORBIDDEN_IN_AM_ELIXIR) {
      assert.ok(
        !pattern.test(elixirText),
        `${id} leaked forbidden pattern ${pattern} under AM_ELIXIR_DEFAULT_CONTEXT`
      );
    }
  });
}

// 4) Check every SkillIntent composition
console.log("\n-- SkillIntent Composed Prompts (<= 900 words, 1-2 skills) --");
const expectedIntents = [
  "social_post",
  "social_carousel",
  "content_ideas",
  "campaign_pack",
  "competitor_spy",
  "ads_spy",
  "page_audit",
];

for (const intent of expectedIntents) {
  const aceComposed = composeSkillPrompt(intent, ACE_GEAR_DEFAULT_CONTEXT);
  const elixirComposed = composeSkillPrompt(intent, AM_ELIXIR_DEFAULT_CONTEXT);

  check(
    `Intent "${intent}" [${aceComposed.skillIds.join(" + ")}] (ace=${aceComposed.estimatedWords}w, elixir=${elixirComposed.estimatedWords}w, max=900w)`,
    () => {
      assert.ok(
        aceComposed.skillIds.length >= 1 && aceComposed.skillIds.length <= 2,
        `${intent} injected ${aceComposed.skillIds.length} skills (expected 1-2)`
      );
      assert.ok(
        aceComposed.estimatedWords <= 900,
        `${intent} (ace-gear) exceeded 900 words: ${aceComposed.estimatedWords}`
      );
      assert.ok(
        elixirComposed.estimatedWords <= 900,
        `${intent} (am-elixir) exceeded 900 words: ${elixirComposed.estimatedWords}`
      );
      for (const pattern of FORBIDDEN_IN_AM_ELIXIR) {
        assert.ok(
          !pattern.test(elixirComposed.systemPrompt),
          `${intent} leaked forbidden pattern ${pattern} under AM_ELIXIR_DEFAULT_CONTEXT`
        );
      }
      assert.ok(
        elixirComposed.systemPrompt.includes("A&M Elixir"),
        `${intent} missing A&M Elixir context`
      );
    }
  );
}

// 5) Check CS skills intact & isolated
console.log("\n-- Customer Service Skills Preservation --");
check("CS skills registered and buildSystemPromptForIntent intact", () => {
  const csIds = [
    "human-egyptian-persona",
    "padel-tennis-expert",
    "sales-and-objections",
    "problem-solving",
    "summarization-memory",
  ];
  for (const id of csIds) {
    assert.equal(SKILL_REGISTRY[id]?.category, "cs", `Missing CS skill ${id}`);
  }
  const csPrompt = buildSystemPromptForIntent({ intent: "catalog", frustrated: false });
  assert.ok(csPrompt.includes("search_products"), "CS prompt missing search_products rule");
  assert.ok(!csPrompt.includes("Hook Architect"), "Growth skill leaked into CS prompt");
});

// 6) Check Telegram /skills summary output
console.log("\n-- Telegram /skills Summary --");
check("getSkillRouterSummary() clean Arabic, < 4000 chars, zero ** or # markdown", () => {
  for (const ctx of [ACE_GEAR_DEFAULT_CONTEXT, AM_ELIXIR_DEFAULT_CONTEXT]) {
    const summary = getSkillRouterSummary(ctx);
    assert.ok(summary.length > 200 && summary.length < 4000, `Unexpected length: ${summary.length}`);
    assert.ok(!summary.includes("**"), "Summary contains raw ** markdown");
    assert.ok(!/(^|\s)#\S*/m.test(summary), "Summary contains raw # markdown");
    assert.ok(!summary.includes("\uFFFD"), "Summary contains mojibake");
    for (const id of GROWTH_SKILL_IDS) {
      assert.ok(summary.includes(id), `Summary missing skill ID ${id}`);
    }
    for (const cmd of ["/brand", "/carousel", "/campaign", "/spy", "/ads_spy", "/ideas", "/post", "/card"]) {
      assert.ok(summary.includes(cmd), `Summary missing command ${cmd}`);
    }
  }
});

// 7) Verify INTENT_SKILL_MAP keys match exactly
check("INTENT_SKILL_MAP covers all 7 intents", () => {
  assert.deepEqual(Object.keys(INTENT_SKILL_MAP).sort(), [...expectedIntents].sort());
});

console.log("\n=== Result ===");
if (failures > 0) {
  console.error(`FAILED with ${failures} error(s).`);
  process.exit(1);
}
console.log("ALL CHECKS PASSED (0 failures).");
