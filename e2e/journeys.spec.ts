import zlib from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i] ?? 0;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeValidTestPngBuffer(width = 32, height = 32): Buffer {
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      raw[px] = 220;
      raw[px + 1] = 140;
      raw[px + 2] = 75;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", zlib.deflateSync(raw)),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function installDeterministicEnv(page: Page) {
  await page.addInitScript(() => {
    // Freeze "today" to Monday 2026-12-14 so every split starts on a training day.
    const fixedNow = new Date("2026-12-14T10:00:00.000Z").valueOf();
    const OriginalDate = Date;
    class FixedDate extends OriginalDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) {
          super(fixedNow);
        } else {
          // @ts-expect-error forwarding variable constructor arguments
          super(...args);
        }
      }
      static now(): number {
        return fixedNow;
      }
    }
    window.Date = FixedDate as DateConstructor;

    // Count real canvas-confetti <canvas> mounts without mocking confetti behavior.
    const w = window as unknown as { __liftedConfettiCount?: number };
    w.__liftedConfettiCount = 0;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node instanceof HTMLCanvasElement) {
            w.__liftedConfettiCount = (w.__liftedConfettiCount ?? 0) + 1;
          }
        }
      }
    });
    const attach = () => {
      if (document.body) {
        observer.observe(document.body, { childList: true });
      }
    };
    if (document.body) {
      attach();
    } else {
      window.addEventListener("DOMContentLoaded", attach, { once: true });
    }
  });
}

async function expectNoAxeViolations(page: Page, screenLabel: string) {
  // Wait for Framer Motion card/route fade-ins (<= 300 ms) and transient decorative confetti overlays to finish.
  await page.waitForFunction(() => {
    const els = Array.from(document.querySelectorAll("main div"));
    const settled = els.every((el) => {
      const opacity = window.getComputedStyle(el).opacity;
      return !opacity || Number(opacity) === 1;
    });
    const noConfettiCanvas = document.querySelectorAll("body > canvas").length === 0;
    return settled && noConfettiCanvas;
  });
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations,
    `Accessibility violations on ${screenLabel}: ${JSON.stringify(results.violations, null, 2)}`
  ).toEqual([]);
}

async function completeOnboarding(
  page: Page,
  options: { email: string; daysPerWeek: 3 | 4 | 5; diet?: "Veg" | "Egg" | "Any" }
) {
  await page.goto("/setup");
  await expect(page.getByRole("heading", { name: "Your body basics" })).toBeVisible();
  await expectNoAxeViolations(page, "Setup Step 1");

  await page.getByRole("spinbutton", { name: "Height (cm)" }).fill("176");
  await page.getByRole("spinbutton", { name: "Weight (kg)" }).fill("74");
  await page.getByRole("spinbutton", { name: "Age (years)" }).fill("27");
  await page.getByRole("button", { name: "Male", exact: true }).click();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Pick your goal" })).toBeVisible();
  await expectNoAxeViolations(page, "Setup Step 2");

  await page.getByRole("button", { name: /Get ripped/i }).click();
  await page.getByRole("button", { name: String(options.daysPerWeek), exact: true }).click();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: /Gear, injuries & food/i })).toBeVisible();
  await expectNoAxeViolations(page, "Setup Step 3");

  await page.getByRole("button", { name: /Full gym/i }).click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await page.getByRole("button", { name: options.diet ?? "Any", exact: true }).click();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Save your plan" })).toBeVisible();
  await expectNoAxeViolations(page, "Setup Step 4");

  await page.getByRole("textbox", { name: "Email" }).fill(options.email);
  await page.getByLabel("Password").fill("StrongPass123!");
  await page.getByRole("button", { name: "Build my week" }).click();

  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByRole("progressbar", { name: "Done" })).toBeVisible();
}

test.describe("Critical Mobile Journeys (390x844)", () => {
  test("1) New user completes setup, creates account, and sees plan for chosen days", async ({
    page,
  }) => {
    await installDeterministicEnv(page);
    const email = `e2e-j1-${Date.now()}@lifted.app`;

    await completeOnboarding(page, { email, daysPerWeek: 5, diet: "Any" });
    await expectNoAxeViolations(page, "Plan screen");

    // Verify 7-day strip matches the chosen 5-day Push/Pull/Legs schedule
    const weekNav = page.getByRole("navigation", { name: "Week days" });
    const dayButtons = weekNav.getByRole("button");
    await expect(dayButtons).toHaveCount(7);

    let trainingDays = 0;
    let restDays = 0;
    for (let i = 0; i < 7; i += 1) {
      await dayButtons.nth(i).click();
      const heading = await page.getByRole("heading", { level: 1 }).textContent();
      if (heading?.includes("Rest Day")) {
        restDays += 1;
      } else {
        trainingDays += 1;
      }
    }
    expect(trainingDays).toBe(5);
    expect(restDays).toBe(2);
    await page.getByRole("link", {name: "Home"}).click();
    await expect(page.getByRole("heading", {name: "Daily nutrition"})).toBeVisible();
    await expectNoAxeViolations(page, "Home");
    await page.locator(".calorie-switch").click();
    await expect(page.locator(".calorie-switch")).toContainText("kcal eaten");
    await page.getByRole("button",{name:/Protein/}).click();
    await expect(page.getByRole("region",{name:"Protein by meal"})).toBeVisible();
    await page.getByRole("button",{name:/Protein/}).click();
    const preview = page.getByRole("navigation", { name: "Preview your week" });
    await preview.getByRole("button").nth(1).click();
    await expect(preview.getByRole("button").nth(1)).toHaveAttribute("aria-pressed", "true");
    await page.locator(".start-link").click();
    await expect(page).toHaveURL(/day=1/);
    await page.getByRole("link", {name:"Home", exact:true}).click();
    await expect(preview).toBeVisible();
    for (const width of [320,360,390,430,768,1024,1440]) {
      await page.setViewportSize({width,height:844});
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      expect(await preview.evaluate(nav => nav.scrollWidth <= nav.clientWidth)).toBeTruthy();
    }
    await page.getByRole("link", {name: /Settings/}).click();
    await page.getByText("Edit fitness profile").click();
    await page.getByLabel("Days per week").fill("3");
    await page.getByRole("button",{name:"Save and update plan"}).click();
    await expect(page.getByText(/Profile saved/)).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", {name:"Export records"}).click();
    expect((await download).suggestedFilename()).toMatch(/^lifted-.*\.json$/);
    await page.getByLabel("Appearance").selectOption("dark");
    await page.getByRole("link",{name:"Home"}).click();
    await expect(page.getByRole("heading",{name:"Daily nutrition"})).toBeVisible();
    await expectNoAxeViolations(page,"Home in dark mode");
  });

  test("2) User ticks every exercise for today, sees full progress ring + single confetti, surviving reload", async ({
    page,
  }) => {
    await installDeterministicEnv(page);
    const email = `e2e-j2-${Date.now()}@lifted.app`;

    await completeOnboarding(page, { email, daysPerWeek: 4, diet: "Any" });
    await expectNoAxeViolations(page, "Plan screen before ticks");
    await page.getByRole("button",{name:"Start session"}).click();
    await expect(page.getByRole("navigation",{name:"Primary navigation"})).toHaveCount(0);
    await page.getByRole("button",{name:"Replay",exact:false}).click();
    await page.getByRole("button",{name:/Instructions/}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button",{name:"Close"}).click();
    await page.getByRole("button",{name:"+2.5 kg"}).click();
    await page.getByRole("button",{name:/Save set 1 of/}).click();
    await expect(page.locator('[data-set="2"] input[name="kg"]')).toBeFocused();
    await page.getByRole("button",{name:"Pause"}).click();
    await page.getByRole("button",{name:"Minimize timer"}).click();
    await page.getByRole("button",{name:"Expand timer"}).click();
    await page.getByRole("button",{name:"Resume",exact:true}).click();
    await page.getByRole("button",{name:"Undo set 1"}).click();
    await expect(page.getByRole("button",{name:/Save set 1 of/})).toBeVisible();
    await page.getByRole("button",{name:"Exit focus"}).click();

    await page.getByText(/Track individual sets/).first().click();
    await page.getByRole("button", {name: /Save set 1 of/}).first().click();
    await expect(page.getByRole("button",{name: /Update set 1 of/})).toBeVisible();
    await page.reload();
    await page.getByText(/Track individual sets/).first().click();
    await expect(page.getByRole("button",{name: /Update set 1 of/})).toBeVisible();
    const checkboxes = page.getByRole("checkbox");
    const total = await checkboxes.count();
    expect(total).toBeGreaterThanOrEqual(4);

    const ring = page.getByRole("progressbar", { name: "Done" });
    await expect(ring).toHaveAttribute("aria-valuenow", "0");

    // Tick all but the final exercise: confetti must stay at 0
    for (let i = 0; i < total - 1; i += 1) {
      await checkboxes.nth(i).click();
      await expect(checkboxes.nth(i)).toHaveAttribute("aria-checked", "true");
    }
    const confettiBeforeLast = await page.evaluate(
      () => (window as unknown as { __liftedConfettiCount?: number }).__liftedConfettiCount ?? 0
    );
    expect(confettiBeforeLast).toBe(0);

    // Tick the last exercise: progress ring hits full and confetti fires once
    await checkboxes.nth(total - 1).click();
    await expect(checkboxes.nth(total - 1)).toHaveAttribute("aria-checked", "true");
    await expect(ring).toHaveAttribute("aria-valuenow", String(total));
    await expect(ring).toHaveAttribute("aria-valuemax", String(total));
    await expect(page.getByText("Workout complete!")).toBeVisible();

    await expect
      .poll(async () =>
        page.evaluate(
          () =>
            (window as unknown as { __liftedConfettiCount?: number }).__liftedConfettiCount ?? 0
        )
      )
      .toBe(1);

    // Reload and confirm state survives cleanly with no duplicate confetti
    await page.reload();
    await expect(page.getByRole("progressbar", { name: "Done" })).toHaveAttribute(
      "aria-valuenow",
      String(total)
    );
    for (let i = 0; i < total; i += 1) {
      await expect(page.getByRole("checkbox").nth(i)).toHaveAttribute(
        "aria-checked",
        "true"
      );
    }
    const confettiAfterReload = await page.evaluate(
      () => (window as unknown as { __liftedConfettiCount?: number }).__liftedConfettiCount ?? 0
    );
    expect(confettiAfterReload).toBe(0);
  });

  test("3) User analyzes meal photo with FakeVisionClient, edits servings, saves, and sees Eat totals change", async ({
    page,
  }) => {
    await installDeterministicEnv(page);
    const email = `e2e-j3-${Date.now()}@lifted.app`;

    await completeOnboarding(page, { email, daysPerWeek: 3, diet: "Veg" });

    // Record initial calories remaining on Eat screen
    await page.getByRole("link", { name: "Meals" }).click();
    await expect(page).toHaveURL(/\/eat$/);
    const kcalHeading = page.getByRole("heading", { level: 1 });
    await expect(kcalHeading).toContainText(/kcal left/i);
    await expectNoAxeViolations(page, "Eat screen before meal");

    await page.locator(".daily-fuel").getByRole("button",{name:/Protein/}).click();
    await expect(page.getByRole("region",{name:"Protein by meal"})).toBeVisible();
    const beforeText = (await kcalHeading.textContent()) ?? "";
    const beforeKcal = Number(beforeText.match(/(\d+)/)?.[1] ?? "0");
    expect(beforeKcal).toBeGreaterThan(500);

    // Navigate to Log screen and run axe
    await page.getByRole("button", { name: "Log", exact: true }).click();
    await page.getByRole("link", { name: "Scan a meal" }).click();
    await expect(page).toHaveURL(/\/log$/);
    await expectNoAxeViolations(page, "Log screen");

    // Exercise the shutter and retake flow without requesting camera access.
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10);
        const interval = window.setInterval(() => {
          if (!stream.active) window.clearInterval(interval);
          else context.fillRect(0, 0, canvas.width, canvas.height);
        }, 100);
        return stream;
      };
    });
    await page.getByRole("button", { name: "Open camera" }).click();
    await page.getByRole("button", { name: "Take photo" }).click();
    await expect(page.getByAltText("Selected meal preview")).toBeVisible();
    await page.getByRole("button", { name: "Remove photo or retake" }).click();

    await page.getByLabel("Meal photo").setInputFiles({
      name: "lunch.png",
      mimeType: "image/png",
      buffer: makeValidTestPngBuffer(),
    });
    await page
      .getByRole("textbox", { name: "Short description" })
      .fill("2 rotis and dal");
    await page.getByRole("button", { name: "Analyze meal" }).click();

    await expect(page.getByRole("heading", { name: "Meal items" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Roti (Whole Wheat)" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Dal (Cooked Toor/Yellow Dal)" })
    ).toBeVisible();

    // Edit servings: increase Roti from 2 to 2.5 (+53 kcal -> 365 + 53 = 418 kcal total)
    await page
      .getByRole("button", { name: "Increase Servings for Roti (Whole Wheat)" })
      .click();
    await expect(page.getByText("2.5", { exact: true })).toBeVisible();

    await expectNoAxeViolations(page, "Log screen with analyzed items");

    await page.getByRole("button", { name: "Save meal" }).click();
    await expect(page).toHaveURL(/\/eat$/);

    await expectNoAxeViolations(page, "Eat screen after saving meal");
    await expect
      .poll(async () => {
        const txt = (await kcalHeading.textContent()) ?? "";
        return Number(txt.match(/(\d+)/)?.[1] ?? "0");
      })
      .toBeLessThan(beforeKcal);

    const afterText = (await kcalHeading.textContent()) ?? "";
    const afterKcal = Number(afterText.match(/(\d+)/)?.[1] ?? "0");
    expect(beforeKcal - afterKcal).toBeGreaterThanOrEqual(400);
    await page.getByRole("link",{name:"Edit",exact:true}).first().click();
    await page.getByRole("textbox",{name:"Short description"}).fill("Updated lunch");
    await page.getByRole("button",{name:"Save meal"}).click();
    await expect(page.getByText("Updated lunch")).toBeVisible();
    await expect(page.getByRole("link",{name:"Repeat today"})).toHaveCount(1);
  });
});

test("Flex preview, workout history, Fuel and Weekly",async({page})=>{
  await installDeterministicEnv(page);
  await completeOnboarding(page,{email:`flex-${Date.now()}@lifted.app`,daysPerWeek:4,diet:"Any"});
  await page.getByText("Lifted Flex · Adjust workout").click();
  await page.getByRole("button",{name:"Preview adjustment"}).click();
  await page.getByRole("button",{name:"Apply changes"}).click();
  await expect(page.getByText("Workout updated.")).toBeVisible();
  await page.getByRole("link",{name:/Browse exercise library/}).click();
  await page.getByLabel("Search exercises").fill("Bench Press");
  await expect(page.getByRole("heading",{name:/Bench Press/})).toBeVisible();
  await page.getByRole("button",{name:/Add to template/}).click();
  await page.getByLabel("Template name").fill("Upper");
  await page.getByRole("button",{name:/Save template/}).click();
  await page.getByRole("link",{name:"Workout",exact:true}).click();
  await page.getByRole("button",{name:"Start session"}).click();
  await page.getByText(/Tools ·/).click();
  await page.getByRole("button",{name:"Use lb for sets"}).click();
  await page.locator('[data-set="1"] input[name="kg"]').fill("110.23");
  await page.context().setOffline(true);
  await page.getByRole("button",{name:/Save set 1 of/}).click();
  await expect(page.getByText(/sets queued for sync/)).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(/sets queued for sync/)).toHaveCount(0);
  await page.getByRole("button",{name:"Exit focus"}).click();
  await page.getByRole("link",{name:"Meals",exact:true}).click();
  await page.getByText(/Lifted Fuel · Plan/).click();
  await page.getByRole("button",{name:"View meal",exact:true}).click();
  await page.getByRole("button",{name:"Confirm and log"}).click();
  await expect(page.getByText("Meal saved.",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Progress",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Lifted Weekly"})).toBeVisible();
  await page.getByText("Personal records & strength").click();
  await expect(page.getByText(/Heaviest · 50 kg/)).toBeVisible();
  await page.getByText("Measurements & private photos").click();
  await page.getByLabel("Passphrase").fill("browser test vault");
  await page.getByLabel("Private progress photo").setInputFiles({
    name:"progress.png",mimeType:"image/png",buffer:makeValidTestPngBuffer(),
  });
  await expect(page.getByText("Photo saved.")).toBeVisible();
  await page.getByRole("button",{name:/View 20/}).click();
  await expect(page.getByAltText("Before",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Lock photos"}).click();
  await page.getByRole("link",{name:/Settings/}).click();
  await page.getByText("Import account records").click();
  await page.getByLabel("Account export").setInputFiles({
    name:"backup.json",mimeType:"application/json",
    buffer:Buffer.from(JSON.stringify({workout_logs:[],meal_logs:[],weights:[{date:"2026-09-01",weight_kg:71}]})),
  });
  await page.getByRole("button",{name:"Confirm import"}).click();
  await expect(page.getByText("Imported 1 records.")).toBeVisible();
});
