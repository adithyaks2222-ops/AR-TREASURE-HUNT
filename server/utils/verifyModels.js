const assert = require('assert');
const mongoose = require('mongoose');

const {
  User,
  Game,
  Team,
  TeamMember,
  Animal,
  Question,
  Route,
  TeamAssignment,
  Marker,
  Location,
  Capture,
  ActivityLog,
  GameSession,
} = require('../models');

const EXPECTED_MODELS = [
  { model: User, name: 'User', collection: 'users' },
  { model: Game, name: 'Game', collection: 'games' },
  { model: Team, name: 'Team', collection: 'teams' },
  { model: TeamMember, name: 'TeamMember', collection: 'team_members' },
  { model: Animal, name: 'Animal', collection: 'animals' },
  { model: Question, name: 'Question', collection: 'questions' },
  { model: Route, name: 'Route', collection: 'routes' },
  { model: TeamAssignment, name: 'TeamAssignment', collection: 'team_assignments' },
  { model: Marker, name: 'Marker', collection: 'markers' },
  { model: Location, name: 'Location', collection: 'locations' },
  { model: Capture, name: 'Capture', collection: 'captures' },
  { model: ActivityLog, name: 'ActivityLog', collection: 'activity_logs' },
  { model: GameSession, name: 'GameSession', collection: 'game_sessions' },
];

const expectValidationFailure = async (doc, label) => {
  let failed = false;
  try {
    await doc.validate();
  } catch (err) {
    failed = err.name === 'ValidationError';
  }
  assert.strictEqual(failed, true, `Expected ValidationError for ${label}`);
};

const run = async () => {
  console.log('--- Phase 2: Model Registration & Schema Verification ---');

  // 1. Confirm model registration and collection names
  const registered = mongoose.modelNames();
  for (const { model, name, collection } of EXPECTED_MODELS) {
    assert.ok(registered.includes(name), `Model ${name} is not registered`);
    assert.strictEqual(
      model.collection.collectionName,
      collection,
      `Expected collection ${collection} for ${name}, got ${model.collection.collectionName}`
    );
  }
  console.log(`[PASS] All 13 models registered with expected collection names.`);

  // Synthetic ObjectIds for in-memory relationship validation only
  const idA = new mongoose.Types.ObjectId();
  const idB = new mongoose.Types.ObjectId();
  const idC = new mongoose.Types.ObjectId();
  const idD = new mongoose.Types.ObjectId();
  const idE = new mongoose.Types.ObjectId();

  // 2. Validate representative valid documents (in-memory only, no DB writes)
  const validUser = new User({
    name: '  Alice Explorer ',
    email: '  ALICE@Example.COM ',
    passwordHash: '$2b$10$hashedpasswordplaceholder',
    role: 'ADMIN',
  });
  await validUser.validate();
  assert.strictEqual(validUser.email, 'alice@example.com');
  assert.strictEqual(User.schema.path('passwordHash').options.select, false);

  const validGame = new Game({
    name: 'Campus Hunt',
    roomCode: ' hunt26 ',
    admin: idA,
  });
  await validGame.validate();
  assert.strictEqual(validGame.roomCode, 'HUNT26');
  assert.strictEqual(validGame.status, 'DRAFT');

  const validTeam = new Team({
    name: 'Red Foxes',
    game: idA,
    assignedAnimal: idB,
    currentQuestion: idC,
    completedQuestions: [idD],
  });
  await validTeam.validate();

  const validTeamMember = new TeamMember({
    team: idA,
    user: idB,
    game: idC,
    role: 'LEADER',
  });
  await validTeamMember.validate();

  const validAnimal = new Animal({
    name: 'Arctic Fox',
    modelAssetPath: '/assets/models/arctic-fox.glb',
    previewImagePath: '/assets/images/arctic-fox.png',
  });
  await validAnimal.validate();

  const validLocation = new Location({
    name: 'Main Courtyard',
    latitude: 12.9716,
    longitude: 77.5946,
    allowedRadiusMeters: 30,
  });
  await validLocation.validate();

  const validMarker = new Marker({
    name: 'Courtyard Plaque',
    identifier: 'MARKER_COURTYARD_01',
    referenceImagePath: '/uploads/markers/courtyard.jpg',
    mindTargetPath: '/uploads/targets/courtyard.mind',
    location: idA,
  });
  await validMarker.validate();
  assert.strictEqual(Marker.schema.path('question'), undefined);

  const validQuestion = new Question({
    game: idA,
    questionText: 'Where does the sundial point at noon?',
    answerHash: '$2b$10$answerhashplaceholder',
    difficulty: 'MEDIUM',
    location: idB,
    marker: idC,
    nextQuestion: idD,
  });
  await validQuestion.validate();
  assert.strictEqual(Question.schema.path('answerHash').options.select, false);

  const validRoute = new Route({
    game: idA,
    name: 'North Wing Loop',
    questions: [idB, idC],
    createdBy: idD,
  });
  await validRoute.validate();

  const validAssignment = new TeamAssignment({
    game: idA,
    team: idB,
    route: idC,
    animal: idD,
  });
  await validAssignment.validate();

  const clientPastDate = new Date('2000-01-01T00:00:00.000Z');
  const validCapture = new Capture({
    game: idA,
    team: idB,
    player: idC,
    question: idD,
    animal: idE,
    marker: idA,
    capturedAt: clientPastDate,
  });
  await validCapture.validate();
  assert.ok(validCapture.capturedAt instanceof Date);
  assert.notStrictEqual(validCapture.capturedAt.getTime(), clientPastDate.getTime());

  const validLog = new ActivityLog({
    game: idA,
    team: idB,
    player: idC,
    eventType: 'ANIMAL_CAPTURED',
    details: { animalName: 'Arctic Fox' },
    sequenceNumber: 1,
  });
  await validLog.validate();
  assert.ok(validLog.timestamp instanceof Date);

  const validSession = new GameSession({
    game: idA,
    status: 'ACTIVE',
  });
  await validSession.validate();

  console.log('[PASS] Representative valid documents passed validation.');

  // 3. Reject missing required fields
  await expectValidationFailure(new User({}), 'User missing required fields');
  await expectValidationFailure(new Game({}), 'Game missing required fields');
  await expectValidationFailure(new Team({}), 'Team missing required fields');
  await expectValidationFailure(new TeamMember({}), 'TeamMember missing required fields');
  await expectValidationFailure(new Animal({}), 'Animal missing required fields');
  await expectValidationFailure(new Location({}), 'Location missing required fields');
  await expectValidationFailure(new Marker({}), 'Marker missing required fields');
  await expectValidationFailure(new Question({}), 'Question missing required fields');
  await expectValidationFailure(new Route({}), 'Route missing required fields');
  await expectValidationFailure(new TeamAssignment({}), 'TeamAssignment missing required fields');
  await expectValidationFailure(new Capture({}), 'Capture missing required fields');
  await expectValidationFailure(new ActivityLog({}), 'ActivityLog missing required fields');
  await expectValidationFailure(new GameSession({}), 'GameSession missing required fields');
  console.log('[PASS] Missing required fields rejected across all 13 models.');

  // 4. Enum restrictions
  await expectValidationFailure(
    new User({ name: 'Bob', email: 'bob@example.com', passwordHash: 'x', role: 'SUPERUSER' }),
    'User invalid role enum'
  );
  await expectValidationFailure(
    new Game({ name: 'G', roomCode: 'ABCD', admin: idA, status: 'UNKNOWN' }),
    'Game invalid status enum'
  );
  await expectValidationFailure(
    new Question({
      game: idA,
      questionText: 'Q',
      answerHash: 'H',
      difficulty: 'IMPOSSIBLE',
      location: idB,
      marker: idC,
    }),
    'Question invalid difficulty enum'
  );
  await expectValidationFailure(
    new ActivityLog({
      game: idA,
      eventType: 'INVALID_EVENT',
      sequenceNumber: 1,
    }),
    'ActivityLog invalid eventType enum'
  );
  console.log('[PASS] Enum restrictions enforced.');

  // 5. Coordinate & radius validation
  await expectValidationFailure(
    new Location({ name: 'Bad Lat High', latitude: 91, longitude: 0, allowedRadiusMeters: 25 }),
    'Location latitude > 90'
  );
  await expectValidationFailure(
    new Location({ name: 'Bad Lat Low', latitude: -91, longitude: 0, allowedRadiusMeters: 25 }),
    'Location latitude < -90'
  );
  await expectValidationFailure(
    new Location({ name: 'Bad Lng High', latitude: 0, longitude: 181, allowedRadiusMeters: 25 }),
    'Location longitude > 180'
  );
  await expectValidationFailure(
    new Location({ name: 'Bad Lng Low', latitude: 0, longitude: -181, allowedRadiusMeters: 25 }),
    'Location longitude < -180'
  );
  await expectValidationFailure(
    new Location({ name: 'Bad Radius', latitude: 10, longitude: 10, allowedRadiusMeters: 0 }),
    'Location allowedRadiusMeters < 1'
  );
  console.log('[PASS] Coordinate and radius bounds enforced.');

  // 5b. Route duplicate / empty non-draft validation
  await expectValidationFailure(
    new Route({ game: idA, questions: [idB, idB], status: 'ACTIVE', createdBy: idD }),
    'Route duplicate questions'
  );
  await expectValidationFailure(
    new Route({ game: idA, questions: [], status: 'ACTIVE', createdBy: idD }),
    'Route empty non-draft questions'
  );
  const draftEmptyRoute = new Route({ game: idA, questions: [], status: 'DRAFT', createdBy: idD });
  await draftEmptyRoute.validate();

  // 6. Index definitions check
  for (const { model, name } of EXPECTED_MODELS) {
    const indexes = model.schema.indexes();
    assert.ok(indexes.length > 0, `Expected at least one index on ${name}`);
  }
  console.log('[PASS] Index definitions verified on all 13 schemas.');

  console.log('--- All Phase 2 model verification checks passed! ---');
};

run().catch((err) => {
  console.error('Model verification failed:', err);
  process.exit(1);
});
