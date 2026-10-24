import { pingDatabase, closeDatabase, query } from "../db/connection";
import { runMigrations } from "../db/migrate";
import { UserRepository } from "../repositories/userRepository";

const runTest = async (): Promise<void> => {
  console.log("=== [StudyFlow] MariaDB & Users Verification Test ===");
  console.log("1. Checking connection to MariaDB...");

  const isAlive = await pingDatabase();
  if (!isAlive) {
    console.error(
      "❌ Connection failed! Make sure MariaDB is running and credentials in your .env are correct."
    );
    process.exitCode = 1;
    return;
  }

  console.log("✅ MariaDB is connected successfully.");

  console.log("\n2. Running database migrations...");
  await runMigrations();

  console.log("\n3. Testing UserRepository operations with parameterized queries...");
  const testUsername = `test_student_${Date.now()}`;
  const testEmail = `${testUsername}@vntu.edu.ua`;
  const dummyHash = "$2b$10$abcdefghijklmnopqrstuvwxyz123456"; // sample hash placeholder

  const userId = await UserRepository.create({
    username: testUsername,
    email: testEmail,
    passwordHash: dummyHash,
    role: "student",
  });
  console.log(`✅ Created test user with ID: ${userId}`);

  const fetchedUser = await UserRepository.findByUsername(testUsername);
  if (fetchedUser && fetchedUser.username === testUsername) {
    console.log(`✅ Successfully retrieved user: ${fetchedUser.username} (role: ${fetchedUser.role})`);
  } else {
    throw new Error("Failed to retrieve user by username.");
  }

  // Cleanup test user
  await query("DELETE FROM users WHERE id = ?", [userId]);
  console.log(`✅ Cleaned up temporary test user ID: ${userId}`);

  console.log("\n🎉 ALL TESTS PASSED! TASK-S1-01 is fully functional and verified.");
};

runTest()
  .catch((err) => {
    console.error("❌ Test encountered an error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
