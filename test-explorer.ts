import { exploreWebsite } from "./packages/agent/src/agents/explorer/explorer.agent.ts";

async function testExplorer() {
  console.log("\nStarting TestForge Explorer Agent...\n");

  const result = await exploreWebsite("https://www.saucedemo.com/");

  console.log("\nExploration Result:\n");

  console.log(JSON.stringify(result, null, 2));

  if (result.success) {
    console.log("\nWebsite exploration successful!");
  } else {
    console.log("\nWebsite exploration failed!");
    console.log(result.error);
  }
}

testExplorer().catch(console.error);