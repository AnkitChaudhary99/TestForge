import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function testPlanner() {
  console.log("\nStarting TestForge Planner Agent...\n");

  const { exploreWebsite } = await import(
    "./packages/agent/src/agents/explorer/explorer.agent.ts"
  );

  const { generateTestPlan } = await import(
    "./packages/agent/src/agents/planner/planner.agent.ts"
  );

  // Stage 1: Explore the website.
  const exploration = await exploreWebsite(
    "https://www.saucedemo.com/"
  );

  if (!exploration.success) {
    throw new Error(
      `Exploration failed: ${exploration.error}`
    );
  }

  console.log("\nWebsite exploration completed.");

  // Stage 2: Generate the test plan.
  const testPlan = await generateTestPlan(exploration);

  console.log("\nGenerated Test Plan:\n");

  console.log(JSON.stringify(testPlan, null, 2));

  console.log("\nPlanner Agent execution successful!");
}

testPlanner().catch((error) => {
  console.error("\nPlanner Agent failed:");
  console.error(error);
});