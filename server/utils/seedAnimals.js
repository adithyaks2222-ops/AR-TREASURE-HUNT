require('dotenv').config();

const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const Animal = require('../models/Animal');

const INITIAL_ANIMALS = [
  { code: 'AN001', name: 'Lion', description: 'Savanna apex predator' },
  { code: 'AN002', name: 'Tiger', description: 'Striped jungle hunter' },
  { code: 'AN003', name: 'Wolf', description: 'Pack-hunting forest tracker' },
  { code: 'AN004', name: 'Eagle', description: 'High-altitude sky scout' },
  { code: 'AN005', name: 'Fox', description: 'Agile woodland navigator' },
  { code: 'AN006', name: 'Panda', description: 'Bamboo forest guardian' },
  { code: 'AN007', name: 'Bear', description: 'Mountain wilderness giant' },
  { code: 'AN008', name: 'Deer', description: 'Swift woodland runner' },
  { code: 'AN009', name: 'Rabbit', description: 'Quick meadow explorer' },
  { code: 'AN010', name: 'Elephant', description: 'Mighty savanna matriarch' },
  { code: 'AN011', name: 'Dragon', description: 'Mythic winged guardian' },
  { code: 'AN012', name: 'Leopard', description: 'Stealthy canopy climber' },
  { code: 'AN013', name: 'Peacock', description: 'Iridescent royal bird' },
  { code: 'AN014', name: 'Dolphin', description: 'Clever ocean navigator' },
  { code: 'AN015', name: 'Penguin', description: 'Resilient polar explorer' },
  { code: 'AN016', name: 'Owl', description: 'Nocturnal wisdom keeper' },
  { code: 'AN017', name: 'Cheetah', description: 'Fastest land sprinter' },
  { code: 'AN018', name: 'Phoenix', description: 'Legendary firebird' },
  { code: 'AN019', name: 'Gorilla', description: 'Highland forest protector' },
  { code: 'AN020', name: 'Kangaroo', description: 'Outback bounder' },
];

/**
 * Idempotently seed the 20 developer-maintained Animal records.
 * Safe to run multiple times without creating duplicates.
 */
const seedAnimals = async () => {
  const operations = INITIAL_ANIMALS.map((item) => {
    const slug = item.name.toLowerCase();
    return {
      updateOne: {
        filter: { code: item.code },
        update: {
          $setOnInsert: {
            code: item.code,
            name: item.name,
            description: item.description,
            modelAssetPath: `/assets/models/animals/${slug}.glb`,
            previewImagePath: `/assets/images/animals/${slug}.png`,
            status: 'AVAILABLE',
          },
        },
        upsert: true,
      },
    };
  });

  const result = await Animal.bulkWrite(operations, { ordered: false });
  return {
    inserted: result.upsertedCount || 0,
    totalCatalog: INITIAL_ANIMALS.length,
  };
};

if (require.main === module) {
  connectDB()
    .then(async () => {
      await Animal.syncIndexes();
      const summary = await seedAnimals();
      console.log('Animal seed completed:', summary);
    })
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error('Animal seed failed:', err);
      process.exit(1);
    });
}

module.exports = {
  INITIAL_ANIMALS,
  seedAnimals,
};
