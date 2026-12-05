const crypto = require('crypto');

const createSeededPrng = (seedString) => {
  let hash = 2166136261;
  for (let i = 0; i < seedString.length; i += 1) {
    hash ^= seedString.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const shuffleArrayWithSeed = (items, seed) => {
  const copy = [...items];
  const rand = createSeededPrng(String(seed));
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/**
 * Deterministic DFS + Backtracking + Pruning Route Allocation Engine.
 * Operates strictly in memory on preloaded active questions for a single game.
 */
const allocateRoutes = (input) => {
  if (!input || typeof input !== 'object') {
    return {
      success: false,
      invalidInput: true,
      reason: 'Invalid allocation input: expected configuration object',
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences: [],
        errors: ['Invalid allocation input: expected configuration object'],
      },
    };
  }

  const {
    questions,
    numberOfRoutes,
    questionsPerRoute,
    seed = crypto.randomBytes(8).toString('hex'),
    maxSearchNodes = Number(process.env.ALLOCATION_MAX_SEARCH_NODES) || 100000,
  } = input;

  if (!Array.isArray(questions)) {
    return {
      success: false,
      invalidInput: true,
      reason: 'Invalid allocation input: questions must be an array',
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences: [],
        errors: ['Invalid allocation input: questions must be an array'],
      },
    };
  }

  if (!Number.isInteger(numberOfRoutes) || numberOfRoutes < 1) {
    return {
      success: false,
      invalidInput: true,
      reason: 'Invalid allocation input: numberOfRoutes must be an integer >= 1',
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences: [],
        errors: ['Invalid allocation input: numberOfRoutes must be an integer >= 1'],
      },
    };
  }

  if (!Number.isInteger(questionsPerRoute) || questionsPerRoute < 1) {
    return {
      success: false,
      invalidInput: true,
      reason: 'Invalid allocation input: questionsPerRoute must be an integer >= 1',
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences: [],
        errors: ['Invalid allocation input: questionsPerRoute must be an integer >= 1'],
      },
    };
  }

  if (!Number.isInteger(maxSearchNodes) || maxSearchNodes < 0) {
    return {
      success: false,
      invalidInput: true,
      reason: 'Invalid allocation input: maxSearchNodes must be a non-negative integer',
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences: [],
        errors: ['Invalid allocation input: maxSearchNodes must be a non-negative integer'],
      },
    };
  }

  const requiredCapacity = numberOfRoutes * questionsPerRoute;
  const activeQuestions = questions.filter((q) => q.status === 'ACTIVE');
  const activeMap = new Map(activeQuestions.map((q) => [String(q._id), q]));

  const missingProgressionReferences = [];
  const validationErrors = [];

  for (const q of activeQuestions) {
    if (q.nextQuestion) {
      const nextId = String(q.nextQuestion);
      if (nextId === String(q._id)) {
        validationErrors.push(`Self-referencing progression on ${q.questionId || q._id}`);
      } else if (!activeMap.has(nextId)) {
        missingProgressionReferences.push(
          `${q.questionId || q._id} -> ${nextId} (missing, inactive, or cross-game)`
        );
      }
    }
  }

  if (activeQuestions.length < requiredCapacity) {
    return {
      success: false,
      reason: `Insufficient active questions: need ${requiredCapacity} (${numberOfRoutes} routes x ${questionsPerRoute} questions), found ${activeQuestions.length}`,
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences,
        errors: [
          ...validationErrors,
          `Insufficient active questions (${activeQuestions.length}/${requiredCapacity})`,
        ],
      },
    };
  }

  // Enumerate all valid directed chains of exact length `questionsPerRoute`
  const candidateChains = [];
  for (const startQ of activeQuestions) {
    const chain = [startQ];
    const seen = new Set([String(startQ._id)]);
    let current = startQ;

    while (chain.length < questionsPerRoute) {
      const nextId = current.nextQuestion ? String(current.nextQuestion) : null;
      if (!nextId || !activeMap.has(nextId) || seen.has(nextId)) {
        break;
      }
      const nextQ = activeMap.get(nextId);
      chain.push(nextQ);
      seen.add(nextId);
      current = nextQ;
    }

    if (chain.length === questionsPerRoute) {
      candidateChains.push(chain);
    }
  }

  if (candidateChains.length < numberOfRoutes) {
    return {
      success: false,
      reason: `Cannot form ${numberOfRoutes} valid progression chains of length ${questionsPerRoute} (only ${candidateChains.length} valid chains exist)`,
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences,
        errors: [
          ...validationErrors,
          `Only ${candidateChains.length} valid chains of length ${questionsPerRoute} found; need ${numberOfRoutes}`,
        ],
      },
    };
  }

  // Compute conflict counts (how many other chains share a question) for MRV ordering
  const chainIdSets = candidateChains.map((chain) => new Set(chain.map((q) => String(q._id))));
  const conflictCounts = candidateChains.map((_, i) => {
    let conflicts = 0;
    for (let j = 0; j < candidateChains.length; j += 1) {
      if (i === j) continue;
      for (const qId of chainIdSets[i]) {
        if (chainIdSets[j].has(qId)) {
          conflicts += 1;
          break;
        }
      }
    }
    return conflicts;
  });

  const sortedIndices = candidateChains
    .map((_, idx) => idx)
    .sort((a, b) => conflictCounts[a] - conflictCounts[b]);

  const orderedChains = sortedIndices.map((idx) => candidateChains[idx]);
  const orderedIdSets = sortedIndices.map((idx) => chainIdSets[idx]);

  const usedQuestionIds = new Set();
  const selectedChains = [];
  let searchNodesVisited = 0;
  let searchLimitReached = false;

  const dfs = (startIndex) => {
    if (selectedChains.length === numberOfRoutes) {
      return true;
    }
    if (searchNodesVisited >= maxSearchNodes) {
      searchLimitReached = true;
      return false;
    }

    const needed = numberOfRoutes - selectedChains.length;
    if (orderedChains.length - startIndex < needed) {
      return false;
    }

    // Pruning: count distinct available questions across remaining compatible chains
    const remainingAvailable = new Set();
    let compatibleChainsRemaining = 0;
    for (let i = startIndex; i < orderedChains.length; i += 1) {
      let overlaps = false;
      for (const qId of orderedIdSets[i]) {
        if (usedQuestionIds.has(qId)) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        compatibleChainsRemaining += 1;
        for (const qId of orderedIdSets[i]) {
          remainingAvailable.add(qId);
        }
      }
    }

    if (
      compatibleChainsRemaining < needed ||
      remainingAvailable.size < needed * questionsPerRoute
    ) {
      return false;
    }

    for (let i = startIndex; i < orderedChains.length; i += 1) {
      searchNodesVisited += 1;
      if (searchNodesVisited > maxSearchNodes) {
        searchLimitReached = true;
        return false;
      }

      let overlaps = false;
      for (const qId of orderedIdSets[i]) {
        if (usedQuestionIds.has(qId)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) {
        continue;
      }

      selectedChains.push(orderedChains[i]);
      for (const qId of orderedIdSets[i]) {
        usedQuestionIds.add(qId);
      }

      if (dfs(i + 1)) {
        return true;
      }

      selectedChains.pop();
      for (const qId of orderedIdSets[i]) {
        usedQuestionIds.delete(qId);
      }

      if (searchLimitReached) {
        return false;
      }
    }

    return false;
  };

  const found = dfs(0);

  if (!found) {
    const reason = searchLimitReached
      ? `Search limit (${maxSearchNodes} nodes) reached before finding a complete valid allocation`
      : `No complete set of ${numberOfRoutes} non-overlapping routes of length ${questionsPerRoute} exists`;

    return {
      success: false,
      searchLimitReached,
      reason,
      stats: {
        searchNodesVisited,
        candidateChainsCount: orderedChains.length,
      },
      validationReport: {
        isValid: false,
        duplicateQuestionsDetected: false,
        missingProgressionReferences,
        errors: [...validationErrors, reason],
      },
    };
  }

  // Randomize only route slot order, preserving internal question progression order
  const shuffledRoutes = shuffleArrayWithSeed(selectedChains, seed);

  return {
    success: true,
    routes: shuffledRoutes,
    seed: String(seed),
    stats: {
      searchNodesVisited,
      candidateChainsCount: orderedChains.length,
    },
    validationReport: {
      isValid: true,
      duplicateQuestionsDetected: false,
      missingProgressionReferences,
      errors: [],
    },
  };
};

module.exports = {
  allocateRoutes,
};
