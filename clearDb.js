const { MongoClient } = require("mongodb");
require("dotenv").config();

const uri = process.env.MONGODB_URI;

if (!uri) {
    console.error("Missing MONGODB_URI in .env");
    process.exit(1);
}

const SYSTEM_DATABASES = new Set(["admin", "local", "config"]);

async function wipe() {
    const client = new MongoClient(uri);

    try {
        await client.connect();

        const admin = client.db("admin").admin();
        const { databases } = await admin.listDatabases();

        for (const { name } of databases) {
            if (SYSTEM_DATABASES.has(name)) continue;

            const db = client.db(name);
            console.log(`Wiping database: ${name}`);

            const collections = await db.listCollections().toArray();

            for (const { name: collectionName, type } of collections) {
                if (type !== "collection") continue;

                const result = await db
                    .collection(collectionName)
                    .deleteMany({});

                console.log(
                    `  ${collectionName}: deleted ${result.deletedCount} documents`
                );
            }
        }

        console.log("Wipe completed.");
    } catch (err) {
        console.error("Wipe failed:", err.message);
        process.exitCode = 1;
    } finally {
        await client.close();
    }
}

wipe();