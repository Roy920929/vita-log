// ============================================================================
// VITA log — Gemini v1beta Direct Browser Client (Zero Dependencies)
// ============================================================================

import {
  FOOD_CATEGORIES,
  FORBIDDEN_LEGACY_PREFIXES,
  PRIORITY_MODELS,
  formatOneDecimal,
  inferMealType,
  sanitizeModelId
} from './models.js';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const REQUEST_TIMEOUT_MS = 25000;
const RETRY_DELAY_MS = 1500;
const STATIC_FALLBACK_MODEL = 'gemini-3.5-flash';
const RETRYABLE_HTTP_STATUSES = new Set([503, 429, 500]);
const CONGESTION_BANNER_MESSAGE = 'Google AI 伺服器暫時壅塞，請稍候 10～30 秒重試';

const EXCLUDED_MODEL_SUBSTRINGS = [
  '1.5',
  '2.0',
  '2.5',
  'embedding',
  'imagen',
  'veo',
  'tts',
  'audio',
  'aqa',
  'lyria',
  'robotics',
  'computer-use'
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiApiError extends Error {
  constructor(title, detailMessage, options = {}) {
    super(detailMessage);
    this.name = 'GeminiApiError';
    this.title = title;
    this.detailMessage = detailMessage;
    this.bannerMessage = options.bannerMessage || '';
  }
}

export function stripMarkdownCodeFences(raw) {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json|JSON)?\s*\n?/, '');
  text = text.replace(/\n?```\s*$/, '').trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  return text.trim();
}

function isAllowedGeminiVisionModel(modelId) {
  const lower = String(modelId || '').toLowerCase();
  if (!lower.startsWith('gemini-')) return false;
  if (EXCLUDED_MODEL_SUBSTRINGS.some((kw) => lower.includes(kw))) return false;
  if (FORBIDDEN_LEGACY_PREFIXES.some((prefix) => lower.startsWith(prefix))) return false;
  return true;
}

function sortModelsByPriority(models) {
  const rank = (id) => {
    const lower = id.toLowerCase();
    const exactIdx = PRIORITY_MODELS.indexOf(lower);
    if (exactIdx >= 0) return exactIdx;
    for (let i = 0; i < PRIORITY_MODELS.length; i++) {
      if (lower.startsWith(PRIORITY_MODELS[i])) return 10 + i;
    }
    if (lower.includes('3.5') && lower.includes('flash-lite')) return 20;
    if (lower.includes('3.5') && lower.includes('flash')) return 21;
    if (lower.includes('3.5') && lower.includes('pro')) return 22;
    if (lower.includes('3.') && lower.includes('flash-lite')) return 30;
    if (lower.includes('3.') && lower.includes('flash')) return 31;
    if (lower.includes('3.') && lower.includes('pro')) return 32;
    if (lower.includes('flash-lite')) return 40;
    if (lower.includes('flash')) return 41;
    if (lower.includes('pro')) return 42;
    return 50;
  };
  return [...models].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

function buildCalibrationPrompt(calibrations) {
  if (!Array.isArray(calibrations) || calibrations.length === 0) return '';
  const top20 = calibrations.slice(0, 20);
  const lines = [
    '',
    '【重要：使用者個人歷史校準與餐具習慣（請務必優先參照以下規則進行估算）】'
  ];
  top20.forEach((rule, index) => {
    let line = `${index + 1}. [${rule.category}] ${rule.foodName}：AI 過去曾估算 ${Math.round(rule.aiGrams || 0)}g / ${Math.round(rule.aiCalories || 0)} kcal，但使用者實際修正為 ${Math.round(rule.userGrams || 0)}g / ${Math.round(rule.userCalories || 0)} kcal（已套用/修正 ${rule.useCount || 1} 次）`;
    if (rule.note) {
      line += `；個人筆記：「${rule.note}」`;
    }
    lines.push(line);
  });
  lines.push('請在辨識相同或相似品項、餐具時，優先參照上述使用者的真實份量與熱量標準，並在 reasoning 說明套用的校準依據。');
  return lines.join('\n');
}

function buildMealAnalysisSchema() {
  return {
    type: 'OBJECT',
    properties: {
      overallSummary: { type: 'STRING' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            category: { type: 'STRING' },
            weightGrams: { type: 'NUMBER' },
            calories: { type: 'INTEGER' },
            proteinGrams: { type: 'NUMBER' },
            fatGrams: { type: 'NUMBER' },
            carbsGrams: { type: 'NUMBER' },
            reasoning: { type: 'STRING' }
          },
          required: [
            'name',
            'category',
            'weightGrams',
            'calories',
            'proteinGrams',
            'fatGrams',
            'carbsGrams',
            'reasoning'
          ]
        }
      }
    },
    required: ['overallSummary', 'items']
  };
}

function buildTextRequestBody(promptText, responseSchema, temperature = 0.2) {
  return {
    contents: [
      {
        role: 'user',
        parts: [{ text: promptText }]
      }
    ],
    generationConfig: {
      temperature,
      responseMimeType: 'application/json',
      responseSchema
    }
  };
}

function buildMultimodalRequestBody(promptText, imageBase64, mimeType, responseSchema) {
  return {
    contents: [
      {
        role: 'user',
        parts: [
          { text: promptText },
          {
            inline_data: {
              mime_type: mimeType || 'image/jpeg',
              data: imageBase64
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema
    }
  };
}

function extractCandidateText(responseBody, modelUsed) {
  let root;
  try {
    root = JSON.parse(responseBody);
  } catch (err) {
    throw new GeminiApiError(
      'Gemini 回應外層 JSON 解析失敗',
      `模型：${modelUsed}\n錯誤：${err.message}\n\n原始回應：\n${responseBody}`
    );
  }

  const candidates = root.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    const pf = root.promptFeedback ? JSON.stringify(root.promptFeedback, null, 2) : '';
    throw new GeminiApiError(
      'Gemini 未回傳有效候選結果',
      `模型：${modelUsed}\n${pf ? `Prompt Feedback:\n${pf}\n\n` : ''}完整回應：\n${responseBody}`
    );
  }

  const first = candidates[0];
  const parts = first?.content?.parts || [];
  const combined = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  if (!combined) {
    const reason = first?.finishReason || 'UNKNOWN';
    throw new GeminiApiError(
      `Gemini 回傳空白文字（${reason}）`,
      `模型：${modelUsed}\nFinish Reason: ${reason}\n\n完整回應：\n${responseBody}`
    );
  }
  return combined;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const body = await resp.text();
    return { status: resp.status, ok: resp.ok, body, isTimeout: false, isNetworkError: false };
  } catch (err) {
    if (err.name === 'AbortError') {
      return {
        status: 0,
        ok: false,
        body: `請求超過 ${Math.round(timeoutMs / 1000)} 秒未回應（AbortController Timeout）`,
        isTimeout: true,
        isNetworkError: false
      };
    }
    return {
      status: 0,
      ok: false,
      body: err.message || String(err),
      isTimeout: false,
      isNetworkError: true
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function detectAvailableModels(apiKey) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new GeminiApiError(
      '尚未設定 Gemini API Key',
      '請先點擊右上角齒輪進入「設定」，輸入您的 Gemini API Key 後再試一次。'
    );
  }

  const endpoint = `${BASE_URL}/models?key=${encodeURIComponent(cleanKey)}`;
  const res = await fetchWithTimeout(
    endpoint,
    { method: 'GET', headers: { Accept: 'application/json' } },
    REQUEST_TIMEOUT_MS
  );

  if (res.isTimeout) {
    throw new GeminiApiError(
      '查詢模型清單逾時',
      `Endpoint: ${BASE_URL}/models\n${res.body}`,
      { bannerMessage: CONGESTION_BANNER_MESSAGE }
    );
  }
  if (res.isNetworkError) {
    throw new GeminiApiError(
      '網路連線異常',
      `無法連線至 Gemini API：${res.body}\n\n請確認目前裝置已連網，且未遭到網路防火牆或瀏覽器擴充功能攔截。`
    );
  }

  if (!res.ok) {
    throw new GeminiApiError(
      `無法取得可用模型清單（HTTP ${res.status}）`,
      `Endpoint: ${BASE_URL}/models\nHTTP Status: ${res.status}\n\nResponse Body:\n${res.body || '(空白回應)'}`,
      RETRYABLE_HTTP_STATUSES.has(res.status) ? { bannerMessage: CONGESTION_BANNER_MESSAGE } : {}
    );
  }

  let root;
  try {
    root = JSON.parse(res.body);
  } catch (err) {
    throw new GeminiApiError(
      '模型清單 JSON 解析失敗',
      `無法解析 v1beta/models 回應：\n${err.message}\n\n原始內容：\n${res.body}`
    );
  }

  const modelsArray = Array.isArray(root.models) ? root.models : [];
  const eligible = [];

  for (const obj of modelsArray) {
    const rawName = String(obj?.name || '').trim();
    const modelId = rawName.replace(/^models\//, '');
    if (!modelId) continue;
    const methods = Array.isArray(obj?.supportedGenerationMethods) ? obj.supportedGenerationMethods : [];
    if (!methods.includes('generateContent')) continue;
    if (!isAllowedGeminiVisionModel(modelId)) continue;
    eligible.push(modelId);
  }

  const distinctSorted = sortModelsByPriority(Array.from(new Set(eligible)));
  if (distinctSorted.length === 0) {
    throw new GeminiApiError(
      '未偵測到支援視覺分析的可用 Gemini 模型',
      `已成功連線至 v1beta/models，但未找到符合條件（支援 generateContent 且排除 1.5/2.0/2.5/embedding/tts/audio/imagen/veo/aqa）的 Gemini 模型。\n原始模型數量：${modelsArray.length}`
    );
  }

  const best = distinctSorted[0];
  const topLines = distinctSorted.slice(0, 8).map((m) => `• ${m}`).join('\n');
  const moreLine = distinctSorted.length > 8 ? `\n...（共 ${distinctSorted.length} 個）` : '';

  return {
    selectedModel: best,
    availableModels: distinctSorted,
    statusDetail: `連線成功！已自動選擇最佳模型：${best}\n偵測到 ${distinctSorted.length} 個可用視覺模型：\n${topLines}${moreLine}`
  };
}

async function postGenerateContent(apiKey, modelId, requestBody) {
  const endpoint = `${BASE_URL}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  return fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        Accept: 'application/json'
      },
      body: JSON.stringify(requestBody)
    },
    REQUEST_TIMEOUT_MS
  );
}

function isRetryableResult(res) {
  return res.isTimeout || RETRYABLE_HTTP_STATUSES.has(res.status);
}

function formatAttemptTag(res) {
  if (res.isTimeout) return `逾時 (${Math.round(REQUEST_TIMEOUT_MS / 1000)}s)`;
  if (res.isNetworkError) return `網路異常 (${res.body})`;
  return `HTTP ${res.status}`;
}

/**
 * Executes Gemini generateContent with:
 * - 25s AbortController timeout per request
 * - HTTP 503 / 429 / 500 / timeout: wait 1.5s and auto-retry once
 * - HTTP 404: skip retry on current model and immediately enter fallback chain
 * - Fallback chain: user default -> gemini-3.5-flash -> dynamic v1beta/models eligible vision models
 * - NEVER overwrites the user's saved default model
 */
async function executeGenerateContentWithRetry({
  apiKey,
  initialModelId,
  requestBody,
  onStatusUpdate = null
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new GeminiApiError(
      '尚未設定 Gemini API Key',
      '請先點擊右上角齒輪進入「設定」，貼上您的 Gemini API Key 並儲存後再使用 AI 功能。'
    );
  }

  const primaryModel = sanitizeModelId(initialModelId);
  const triedModels = new Set();
  const attemptsLog = [];
  let lastResponseBody = '';
  let primaryFailureReason = '主模型滿載自動切換';
  let sawCongestion = false;

  const trySingleModel = async (modelId, isPrimary) => {
    triedModels.add(modelId);
    if (!isPrimary && typeof onStatusUpdate === 'function') {
      onStatusUpdate(`主模型暫時無法服務，切換備援模型：${modelId}...`);
    }

    let res = await postGenerateContent(cleanKey, modelId, requestBody);
    lastResponseBody = res.body || lastResponseBody;

    if (res.ok) {
      return { ok: true, res };
    }

    // Immediate fatal errors (auth / bad request / offline network)
    if (res.isNetworkError) {
      attemptsLog.push(`• ${modelId}：${formatAttemptTag(res)}`);
      throw new GeminiApiError(
        '網路連線異常',
        `無法連線至 Gemini API：${res.body}\n\n請確認目前裝置已連網，且未遭到網路防火牆或瀏覽器擴充功能攔截。`
      );
    }

    if (res.status === 401 || res.status === 403) {
      attemptsLog.push(`• ${modelId}：HTTP ${res.status}`);
      throw new GeminiApiError(
        `Gemini API Key 驗證失敗（HTTP ${res.status}）`,
        `Model: ${modelId}\nHTTP Status: ${res.status}\n\nResponse Body:\n${res.body || '(空白回應)'}`
      );
    }

    if (res.status === 400) {
      attemptsLog.push(`• ${modelId}：HTTP 400`);
      throw new GeminiApiError(
        'Gemini API 請求格式錯誤（HTTP 400）',
        `Model: ${modelId}\nHTTP Status: 400\n\nResponse Body:\n${res.body || '(空白回應)'}`
      );
    }

    // HTTP 404: do NOT retry same model, move immediately to fallback
    if (res.status === 404) {
      attemptsLog.push(`• ${modelId}：HTTP 404（不重試，直接降級備援）`);
      if (isPrimary) {
        primaryFailureReason = '主模型不可用自動切換';
      }
      return { ok: false, res };
    }

    // HTTP 503 / 429 / 500 / Timeout: wait 1.5s and auto-retry once
    if (isRetryableResult(res)) {
      sawCongestion = true;
      const firstTag = formatAttemptTag(res);
      attemptsLog.push(`• ${modelId}（第 1 次）：${firstTag}`);
      if (typeof onStatusUpdate === 'function') {
        onStatusUpdate(`${modelId} 回應 ${firstTag}，1.5 秒後自動重試...`);
      }
      await sleep(RETRY_DELAY_MS);

      const retryRes = await postGenerateContent(cleanKey, modelId, requestBody);
      lastResponseBody = retryRes.body || lastResponseBody;
      if (retryRes.ok) {
        return { ok: true, res: retryRes };
      }

      const retryTag = formatAttemptTag(retryRes);
      attemptsLog.push(`• ${modelId}（重試第 2 次）：${retryTag}`);
      if (isRetryableResult(retryRes)) sawCongestion = true;
      if (isPrimary) {
        primaryFailureReason = '主模型滿載自動切換';
      }
      return { ok: false, res: retryRes };
    }

    // Any other non-2xx HTTP status: log and proceed to fallback
    attemptsLog.push(`• ${modelId}：${formatAttemptTag(res)}`);
    return { ok: false, res };
  };

  const buildSuccess = (usedModel, res) => {
    const wasAutoSwitched = usedModel !== primaryModel;
    const switchReason = wasAutoSwitched ? primaryFailureReason : '';
    const modelDisplayLabel = wasAutoSwitched
      ? `模型：${usedModel}（${switchReason}）`
      : usedModel;

    return {
      usedModel,
      requestedModel: primaryModel,
      wasAutoSwitched,
      switchReason,
      modelDisplayLabel,
      rawJsonText: extractCandidateText(res.body, usedModel)
    };
  };

  // Step 1: Primary (user default) model
  const primaryAttempt = await trySingleModel(primaryModel, true);
  if (primaryAttempt.ok) {
    return buildSuccess(primaryModel, primaryAttempt.res);
  }

  // Step 2: Static fallback model (gemini-3.5-flash)
  if (!triedModels.has(STATIC_FALLBACK_MODEL)) {
    const staticAttempt = await trySingleModel(STATIC_FALLBACK_MODEL, false);
    if (staticAttempt.ok) {
      return buildSuccess(STATIC_FALLBACK_MODEL, staticAttempt.res);
    }
  }

  // Step 3: Dynamic v1beta/models discovery fallback (filtered vision models)
  let dynamicModels = [];
  try {
    if (typeof onStatusUpdate === 'function') {
      onStatusUpdate('正在查詢其他可用 Gemini 備援視覺模型...');
    }
    const detected = await detectAvailableModels(cleanKey);
    dynamicModels = detected.availableModels.filter((m) => !triedModels.has(m)).slice(0, 3);
  } catch (err) {
    attemptsLog.push(`• 動態偵測 v1beta/models 失敗：${err.title || err.message}`);
  }

  for (const dynModel of dynamicModels) {
    const dynAttempt = await trySingleModel(dynModel, false);
    if (dynAttempt.ok) {
      return buildSuccess(dynModel, dynAttempt.res);
    }
  }

  throw new GeminiApiError(
    sawCongestion
      ? 'Gemini API 暫時滿載或逾時（已重試並嘗試所有備援模型）'
      : 'Gemini API 呼叫失敗（已嘗試所有備援模型）',
    `預設模型：${primaryModel}\n\n嘗試歷程：\n${attemptsLog.join('\n')}\n\n最後回應內容：\n${lastResponseBody || '(空白回應)'}`,
    { bannerMessage: CONGESTION_BANNER_MESSAGE }
  );
}

function parseMealAnalysisJson({
  cleanedJson,
  modelUsed,
  wasAutoSwitched = false,
  switchReason = '',
  modelDisplayLabel = modelUsed,
  sourceType,
  imageBase64 = null,
  imageDataUrl = null,
  originalTextInput = null,
  defaultMealType = inferMealType()
}) {
  let root;
  try {
    root = JSON.parse(cleanedJson);
  } catch (err) {
    throw new GeminiApiError(
      '餐點 AI 回應解析失敗',
      `無法解析模型回傳的 JSON 格式：\n${err.message}\n\n模型：${modelUsed}\n\n原始回傳內容：\n${cleanedJson}`
    );
  }

  const overallSummary = String(root.overallSummary || '已完成餐點分析').trim();
  const rawItems = Array.isArray(root.items) ? root.items : [];
  const items = [];

  for (const obj of rawItems) {
    const name = String(obj?.name || '').trim();
    if (!name) continue;
    const rawCat = String(obj?.category || '其他').trim();
    const category = FOOD_CATEGORIES.includes(rawCat) ? rawCat : '其他';
    const weightGrams = Math.max(1, Number(obj?.weightGrams) || 100);
    const calories = Math.max(0, Math.round(Number(obj?.calories) || 0));
    const proteinGrams = Math.max(0, Number(obj?.proteinGrams) || 0);
    const fatGrams = Math.max(0, Number(obj?.fatGrams) || 0);
    const carbsGrams = Math.max(0, Number(obj?.carbsGrams) || 0);
    const reasoning = String(obj?.reasoning || '').trim();

    items.push({
      selected: true,
      name,
      category,
      weightGrams,
      calories,
      proteinGrams,
      fatGrams,
      carbsGrams,
      reasoning,
      aiOriginalName: name,
      aiOriginalGrams: weightGrams,
      aiOriginalCalories: calories,
      calibrationNote: ''
    });
  }

  if (items.length === 0) {
    throw new GeminiApiError(
      '未辨識出食物單品',
      `AI 未辨識出明確食物項目。\n\n模型：${modelUsed}\n摘要：${overallSummary}\n\n原始內容：\n${cleanedJson}`
    );
  }

  return {
    items,
    overallSummary,
    modelUsed,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel,
    sourceType,
    defaultMealType,
    imageBase64,
    imageDataUrl,
    originalTextInput
  };
}

// ============================================================================
// 1A. Meal Photo Analysis
// ============================================================================

export async function analyzeMealPhoto({
  apiKey,
  modelId,
  imageBase64,
  imageDataUrl,
  mimeType = 'image/jpeg',
  calibrations = [],
  onStatusUpdate = null
}) {
  const calBlock = buildCalibrationPrompt(calibrations);
  const prompt = `你是一位專業的台灣臨床營養師與視覺份量估算專家。請仔細分析這張餐點照片中的「每一樣獨立食物單品」，並回傳嚴格符合 JSON Schema 的繁體中文分析結果。

估算原則：
1. 盡量拆解照片中所有看得到的單品（例如：白飯、滷雞腿、燙青菜、滷蛋、貢丸湯等），不要全部混成一筆。
2. 參考台灣常見餐具尺寸（免洗便當盒、自助餐鐵盤、超商微波盒、家用飯碗約 150~200g）估算每樣食物的克數（weightGrams）。
3. 依據台灣食品營養成分資料庫估算每樣食物的熱量（calories，單位 kcal）、蛋白質（proteinGrams）、脂肪（fatGrams）、碳水化合物（carbsGrams）。
4. 若菜餚偏油（如炸排骨、自助餐炒菜、便當配菜淋滷汁），請務必將烹調油脂計入脂肪與熱量。
5. category 請從以下分類擇一：主食、蛋白質、蔬菜、便當/餐盒、湯品、飲品、水果、點心/零食、其他。
6. reasoning 欄位請簡明說明份量與熱量估算依據（例如：約八分滿家用白碗、帶皮滷雞腿含滷汁油脂等；若有套用下方使用者個人校準習慣，請明確註記）。${calBlock}`;

  const requestBody = buildMultimodalRequestBody(prompt, imageBase64, mimeType, buildMealAnalysisSchema());
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  return parseMealAnalysisJson({
    cleanedJson: stripMarkdownCodeFences(rawJsonText),
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel,
    sourceType: 'AI_MEAL',
    imageBase64,
    imageDataUrl,
    originalTextInput: null
  });
}

// ============================================================================
// 1B. Natural Language / Voice Text Meal Analysis
// ============================================================================

export async function analyzeMealFromText({
  apiKey,
  modelId,
  mealDescription,
  calibrations = [],
  onStatusUpdate = null
}) {
  const cleanText = String(mealDescription || '').trim();
  if (!cleanText) {
    throw new GeminiApiError(
      '請輸入餐點描述',
      '請先輸入一句話描述您吃的餐點，例如「超商無糖拿鐵中杯＋茶葉蛋兩顆」。'
    );
  }

  const calBlock = buildCalibrationPrompt(calibrations);
  const prompt = `你是一位專業的台灣臨床營養師。使用者用一句自然語言描述剛剛吃的餐點，請拆解為獨立食物單品，並輸出嚴格符合 JSON Schema 的繁體中文分析結果。

【使用者輸入餐點描述】
${cleanText}

估算原則：
1. 將描述中每一樣食物或飲品拆成獨立項目（例如「無糖拿鐵中杯」與「茶葉蛋 2 顆」分開列，份數可直接反應在該單品的克數與熱量中）。
2. 優先依台灣超商（7-11、全家）、台灣常見手搖飲、便當店與外食標準份量估算克數（weightGrams）、熱量（calories）、蛋白質（proteinGrams）、脂肪（fatGrams）、碳水（carbsGrams）。
3. category 請從以下分類擇一：主食、蛋白質、蔬菜、便當/餐盒、湯品、飲品、水果、點心/零食、其他。
4. reasoning 請簡潔說明估算基準（若有套用個人校準習慣請註記）。${calBlock}`;

  const requestBody = buildTextRequestBody(prompt, buildMealAnalysisSchema(), 0.2);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  return parseMealAnalysisJson({
    cleanedJson: stripMarkdownCodeFences(rawJsonText),
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel,
    sourceType: 'AI_TEXT',
    imageBase64: null,
    imageDataUrl: null,
    originalTextInput: cleanText
  });
}

// ============================================================================
// 1C. Recalculate Meal Preview with Refinement Note
// ============================================================================

export async function recalculateMealAnalysis({
  apiKey,
  modelId,
  currentResult,
  currentItems,
  refinementNote,
  calibrations = [],
  onStatusUpdate = null
}) {
  const cleanNote = String(refinementNote || '').trim();
  if (!cleanNote) {
    throw new GeminiApiError(
      '請輸入補充細節',
      '請輸入照片看不出的細節，例如「雞腿去皮」、「飲料微糖」、「醬另放」或「只吃一半」。'
    );
  }

  const currentJson = JSON.stringify(
    currentItems.map((item) => ({
      name: item.name,
      category: item.category,
      weightGrams: item.weightGrams,
      calories: item.calories,
      proteinGrams: item.proteinGrams,
      fatGrams: item.fatGrams,
      carbsGrams: item.carbsGrams,
      reasoning: item.reasoning
    })),
    null,
    2
  );

  const calBlock = buildCalibrationPrompt(calibrations);
  const originalContext = currentResult.originalTextInput
    ? `原始文字描述：${currentResult.originalTextInput}\n`
    : '';

  const prompt = `你是一位專業的台灣營養師。請根據使用者「實際吃法與調整指令」，重新修正以下餐點細項清單（items[]）的品項、克數、熱量與三大營養素，並回傳完整更新後的 JSON Schema。

${originalContext}【目前辨識細項清單】
${currentJson}

【使用者實際吃法 / 調整指令（最高優先，務必嚴格執行）】
${cleanNote}

嚴格調整原則：
1. **刪除未食用項目**：若使用者指明「主食不吃」、「青菜沒吃」、「某樣配菜不吃」，請直接將該項目從回傳的 items 陣列中移除（不可保留）。
2. **去皮／去醬／去湯底**：若指明「肉類去皮」或「雞腿去皮」，請顯著扣除雞皮/外皮脂肪與熱量；若指明「醬汁/湯底不喝」或「醬另放」，請扣除淋汁／湯底油脂與鈉／碳水熱量。
3. **比例與指定重量／數量**：若指明「白飯吃一半」、「整份只吃一半」或具體克數/數量（如「豆腐實際 150g」），請精確依比例或實際重量重算該細項的 weightGrams、calories、proteinGrams、fatGrams、carbsGrams。
4. **保持其餘細項穩定**：未受調整指令影響的單品請保留合理原數值；若使用者補記新食材請新增獨立細項。
5. 在每個異動細項的 reasoning 與 overallSummary 中清楚註記已依「${cleanNote}」完成調整重算。${calBlock}`;

  const schema = buildMealAnalysisSchema();
  const requestBody = currentResult.imageBase64
    ? buildMultimodalRequestBody(prompt, currentResult.imageBase64, 'image/jpeg', schema)
    : buildTextRequestBody(prompt, schema, 0.2);

  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  return parseMealAnalysisJson({
    cleanedJson: stripMarkdownCodeFences(rawJsonText),
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel,
    sourceType: currentResult.sourceType,
    imageBase64: currentResult.imageBase64,
    imageDataUrl: currentResult.imageDataUrl,
    originalTextInput: currentResult.originalTextInput,
    defaultMealType: currentResult.defaultMealType
  });
}

// ============================================================================
// 1D. AI Auto-Fill Nutrition (With Strict Locked Calories Support)
// ============================================================================

export async function autoFillFoodNutrition({
  apiKey,
  modelId,
  foodName,
  weightHintGrams = null,
  lockedCalories = null,
  calibrations = [],
  onStatusUpdate = null
}) {
  const cleanName = String(foodName || '').trim();
  if (!cleanName) {
    throw new GeminiApiError(
      '請先輸入食物品名',
      '請在「食物品名」輸入名稱與大概份量（例如：滷雞腿去皮 1 隻、鹽酥雞約一拳頭），再點擊 AI 自動填寫。'
    );
  }

  const calBlock = buildCalibrationPrompt(calibrations);
  const weightLine =
    weightHintGrams && weightHintGrams > 0
      ? `使用者已參考重量：約 ${formatOneDecimal(weightHintGrams)} g（若品名未另有份量說明，請優先依此克數估算）。`
      : '使用者未指定克數，請依品名中的台灣常見份量（例如 1 隻、1 份、一拳頭、1 杯）合理估算克數。';

  const hasLockedKcal = lockedCalories !== null && Number.isFinite(lockedCalories) && lockedCalories > 0;
  const calorieConstraint = hasLockedKcal
    ? `【嚴格熱量鎖定規則（必守）】
使用者已明確輸入此食物的總熱量為 ${Math.round(lockedCalories)} kcal（例如來自菜單或包裝標示）。
你「絕對不可」更改總熱量！回傳的 calories 必須嚴格等於 ${Math.round(lockedCalories)}，並以此總熱量反推最符合此台灣食物特性的蛋白質（proteinGrams）、脂肪（fatGrams）與碳水化合物（carbsGrams），使 4×P + 9×F + 4×C 高度吻合 ${Math.round(lockedCalories)} kcal。`
    : '使用者未輸入熱量，請依台灣常見營養成分資料庫估算合理熱量（calories）與三大營養素（P/F/C）。';

  const prompt = `你是一位專業的台灣營養師。請依據使用者輸入的食物品名與線索，自動填寫該筆食物的分類、克數、熱量與三大營養素，並嚴格遵守 JSON Schema 輸出。

【食物品名／份量描述】
${cleanName}

${weightLine}
${calorieConstraint}

category 請從以下分類擇一：主食、蛋白質、蔬菜、便當/餐盒、湯品、飲品、水果、點心/零食、其他。
note 請簡短說明估算依據（30 字內）。${calBlock}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      category: { type: 'STRING' },
      weightGrams: { type: 'NUMBER' },
      calories: { type: 'INTEGER' },
      proteinGrams: { type: 'NUMBER' },
      fatGrams: { type: 'NUMBER' },
      carbsGrams: { type: 'NUMBER' },
      note: { type: 'STRING' }
    },
    required: ['category', 'weightGrams', 'calories', 'proteinGrams', 'fatGrams', 'carbsGrams', 'note']
  };

  const requestBody = buildTextRequestBody(prompt, schema, 0.2);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  const cleaned = stripMarkdownCodeFences(rawJsonText);
  let root;
  try {
    root = JSON.parse(cleaned);
  } catch (err) {
    throw new GeminiApiError(
      'AI 自動填寫解析失敗',
      `無法解析 JSON：\n${err.message}\n\n模型：${usedModel}\n原始內容：\n${cleaned}`
    );
  }

  const rawCat = String(root.category || '其他').trim();
  const category = FOOD_CATEGORIES.includes(rawCat) ? rawCat : '其他';

  return {
    category,
    weightGrams: Math.max(1, Number(root.weightGrams) || weightHintGrams || 100),
    calories: hasLockedKcal ? Math.round(lockedCalories) : Math.max(0, Math.round(Number(root.calories) || 0)),
    proteinGrams: Math.max(0, Number(root.proteinGrams) || 0),
    fatGrams: Math.max(0, Number(root.fatGrams) || 0),
    carbsGrams: Math.max(0, Number(root.carbsGrams) || 0),
    note: String(root.note || '').trim(),
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel
  };
}

// ============================================================================
// 2. Nutrition Label Photo Analysis
// ============================================================================

export async function analyzeNutritionLabel({
  apiKey,
  modelId,
  imageBase64,
  imageDataUrl,
  mimeType = 'image/jpeg',
  onStatusUpdate = null
}) {
  const prompt = `你是一位熟悉台灣衛生福利部《包裝食品營養標示應遵行事項》的專業食品營養分析師。請精確辨識照片中的「營養標示」與「成分表」，並以繁體中文輸出嚴格符合 JSON Schema 的結構化資料。

判讀重點：
1. 辨識產品名稱（若照片中看不到明確品名，請依成分表或包裝線索合理命名，如「包裝飲品/餅乾」）。
2. 精準讀取「每一份量（servingSizeGrams，毫升 mL 請以 1:1 視為克數）」與「本包裝含幾份（servingsPerContainer）」。
3. 確認標示是以「每一份（PER_SERVING）」為主，還是僅有「每100公克/每100毫升（PER_100G）」：
   - 若標示同時有「每份」與「每100公克」，優先讀取「每份」數據並設定 basisType = "PER_SERVING"，同時也可填寫 per100g 欄位。
   - 若標示只有「每100公克/每100毫升」，設定 basisType = "PER_100G"，填寫 per100gCalories / per100gProtein / per100gFat / per100gCarbs / per100gSugar / per100gSodiumMg，並同時依單份克數換算填寫 perServing* 欄位。
4. 仔細檢查「高糖（每份糖 ≥ 15g 或每100g ≥ 15g）」、「高鈉（每份鈉 ≥ 600mg 或每100g ≥ 600mg）」、「反式脂肪/高飽和脂肪」以及成分表中的「人工添加物（防腐劑、甜味劑、色素、香料、磷酸鹽、精緻棕櫚油、奶精等）」，在 warnings 陣列中清楚列出警示項目與說明。
5. category 請從以下分類擇一：主食、蛋白質、蔬菜、便當/餐盒、湯品、飲品、水果、點心/零食、其他。`;

  const schema = {
    type: 'OBJECT',
    properties: {
      productName: { type: 'STRING' },
      category: { type: 'STRING' },
      servingSizeGrams: { type: 'NUMBER' },
      servingsPerContainer: { type: 'NUMBER' },
      basisType: { type: 'STRING' },
      perServingCalories: { type: 'NUMBER' },
      perServingProtein: { type: 'NUMBER' },
      perServingFat: { type: 'NUMBER' },
      perServingCarbs: { type: 'NUMBER' },
      perServingSugar: { type: 'NUMBER' },
      perServingSodiumMg: { type: 'NUMBER' },
      per100gCalories: { type: 'NUMBER' },
      per100gProtein: { type: 'NUMBER' },
      per100gFat: { type: 'NUMBER' },
      per100gCarbs: { type: 'NUMBER' },
      per100gSugar: { type: 'NUMBER' },
      per100gSodiumMg: { type: 'NUMBER' },
      ingredientsSummary: { type: 'STRING' },
      warnings: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            type: { type: 'STRING' },
            level: { type: 'STRING' },
            detail: { type: 'STRING' }
          },
          required: ['type', 'level', 'detail']
        }
      }
    },
    required: [
      'productName',
      'category',
      'servingSizeGrams',
      'servingsPerContainer',
      'basisType',
      'perServingCalories',
      'perServingProtein',
      'perServingFat',
      'perServingCarbs',
      'perServingSugar',
      'perServingSodiumMg',
      'ingredientsSummary',
      'warnings'
    ]
  };

  const requestBody = buildMultimodalRequestBody(prompt, imageBase64, mimeType, schema);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  const cleaned = stripMarkdownCodeFences(rawJsonText);
  let root;
  try {
    root = JSON.parse(cleaned);
  } catch (err) {
    throw new GeminiApiError(
      '營養標示解析失敗',
      `無法解析營養標示 JSON：\n${err.message}\n\n模型：${usedModel}\n\n原始內容：\n${cleaned}`
    );
  }

  const productName = String(root.productName || '包裝食品').trim() || '包裝食品';
  const rawCat = String(root.category || '點心/零食').trim();
  const category = FOOD_CATEGORIES.includes(rawCat) ? rawCat : '點心/零食';
  const servingSizeGrams = Number(root.servingSizeGrams) > 0 ? Number(root.servingSizeGrams) : 100;
  const servingsPerContainer = Number(root.servingsPerContainer) > 0 ? Number(root.servingsPerContainer) : 1;
  const isPer100g = String(root.basisType || 'PER_SERVING').toUpperCase().includes('100');

  let perServingCalories = Math.max(0, Number(root.perServingCalories) || 0);
  let perServingProtein = Math.max(0, Number(root.perServingProtein) || 0);
  let perServingFat = Math.max(0, Number(root.perServingFat) || 0);
  let perServingCarbs = Math.max(0, Number(root.perServingCarbs) || 0);
  let perServingSugar = Math.max(0, Number(root.perServingSugar) || 0);
  let perServingSodiumMg = Math.max(0, Number(root.perServingSodiumMg) || 0);

  const factor = servingSizeGrams / 100;
  let conversionNote;
  if (isPer100g) {
    if (Number(root.per100gCalories) > 0) {
      perServingCalories = Number(root.per100gCalories) * factor;
      if (Number(root.per100gProtein) >= 0) perServingProtein = Number(root.per100gProtein) * factor;
      if (Number(root.per100gFat) >= 0) perServingFat = Number(root.per100gFat) * factor;
      if (Number(root.per100gCarbs) >= 0) perServingCarbs = Number(root.per100gCarbs) * factor;
      if (Number(root.per100gSugar) >= 0) perServingSugar = Number(root.per100gSugar) * factor;
      if (Number(root.per100gSodiumMg) >= 0) perServingSodiumMg = Number(root.per100gSodiumMg) * factor;
    }
    conversionNote = `標示基準為每 100g，已依單份 ${formatOneDecimal(servingSizeGrams)}g（× ${factor.toFixed(2)}）自動換算為單份營養素`;
  } else {
    conversionNote = `直接採用營養標示「每份 ${formatOneDecimal(servingSizeGrams)}g」數據（本包裝含 ${formatOneDecimal(servingsPerContainer)} 份）`;
  }

  const warnings = Array.isArray(root.warnings)
    ? root.warnings
        .map((w) => ({
          type: String(w?.type || '成分提醒').trim(),
          level: String(w?.level || 'MEDIUM').toUpperCase(),
          detail: String(w?.detail || '').trim()
        }))
        .filter((w) => w.type || w.detail)
    : [];

  // Deterministic safety net for high sugar & high sodium
  if (perServingSugar >= 15 && !warnings.some((w) => w.type.includes('糖'))) {
    warnings.push({
      type: '高糖警示',
      level: 'HIGH',
      detail: `單份含糖約 ${formatOneDecimal(perServingSugar)}g，建議留意精緻糖攝取量。`
    });
  }
  if (perServingSodiumMg >= 600 && !warnings.some((w) => w.type.includes('鈉'))) {
    warnings.push({
      type: '高鈉警示',
      level: 'HIGH',
      detail: `單份含鈉約 ${Math.round(perServingSodiumMg)}mg，建議搭配水分與新鮮蔬果平衡。`
    });
  }

  return {
    productName,
    category,
    servingSizeGrams,
    servingsPerContainer,
    basisType: isPer100g ? 'PER_100G' : 'PER_SERVING',
    perServingCalories,
    perServingProtein,
    perServingFat,
    perServingCarbs,
    perServingSugar,
    perServingSodiumMg,
    conversionNote,
    ingredientsSummary: String(root.ingredientsSummary || '未偵測到完整成分表文字').trim(),
    warnings,
    imageDataUrl,
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel
  };
}

// ============================================================================
// 3. AI Home Bodyweight Catch-Up Workout Plan
// ============================================================================

export async function recommendHomeWorkout({
  apiKey,
  modelId,
  gapKcal,
  weightKg,
  onStatusUpdate = null
}) {
  const targetKcal = Math.min(1200, Math.max(50, Math.round(gapKcal || 200)));
  const prompt = `你是一位專業體能教練。使用者今日運動消耗還差 ${targetKcal} kcal 才達標，體重約 ${formatOneDecimal(weightKg)} kg，想在家中「無須大型器材（純徒手或單槓／啞鈴可選）」快速補齊這段熱量缺口。
請設計一份具體、安全、好執行的居家徒手補量菜單（4~6 個動作），回傳嚴格符合 JSON Schema 的繁體中文資料。

要求：
1. 清楚標註每個動作的「組數 × 次數或秒數（setsAndReps）」與「組間休息秒數（restSeconds）」。
2. 動作順序由暖身到核心／全身燃脂，並給出一句安全動作要領（tip）。
3. 總時長（totalMinutes）與總預估消耗（estimatedCalories）應合理對應體重 ${formatOneDecimal(weightKg)} kg 與缺口 ${targetKcal} kcal。`;

  const schema = {
    type: 'OBJECT',
    properties: {
      title: { type: 'STRING' },
      totalMinutes: { type: 'INTEGER' },
      estimatedCalories: { type: 'INTEGER' },
      summary: { type: 'STRING' },
      exercises: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            setsAndReps: { type: 'STRING' },
            restSeconds: { type: 'INTEGER' },
            tip: { type: 'STRING' }
          },
          required: ['name', 'setsAndReps', 'restSeconds', 'tip']
        }
      }
    },
    required: ['title', 'totalMinutes', 'estimatedCalories', 'summary', 'exercises']
  };

  const requestBody = buildTextRequestBody(prompt, schema, 0.4);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  const cleaned = stripMarkdownCodeFences(rawJsonText);
  let root;
  try {
    root = JSON.parse(cleaned);
  } catch (err) {
    throw new GeminiApiError(
      'AI 居家補量菜單解析失敗',
      `無法解析 JSON：\n${err.message}\n\n模型：${usedModel}\n原始內容：\n${cleaned}`
    );
  }

  return {
    title: String(root.title || '居家徒手補量菜單').trim(),
    totalMinutes: Math.min(120, Math.max(5, Math.round(Number(root.totalMinutes) || 20))),
    estimatedCalories: Math.max(30, Math.round(Number(root.estimatedCalories) || targetKcal)),
    summary: String(root.summary || '').trim(),
    exercises: Array.isArray(root.exercises)
      ? root.exercises.map((ex) => ({
          name: String(ex?.name || '').trim(),
          setsAndReps: String(ex?.setsAndReps || '3 組 × 12 次').trim(),
          restSeconds: Math.min(180, Math.max(10, Math.round(Number(ex?.restSeconds) || 45))),
          tip: String(ex?.tip || '').trim()
        })).filter((ex) => ex.name)
      : [],
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel
  };
}

// ============================================================================
// 4. AI Next-Meal Recommendation
// ============================================================================

export async function recommendNextMeal({
  apiKey,
  modelId,
  budget,
  dietaryPreferences,
  todayEntries,
  onStatusUpdate = null
}) {
  const remainP = Math.round(budget.targetProteinG - budget.consumedProteinG);
  const remainF = Math.round(budget.targetFatG - budget.consumedFatG);
  const remainC = Math.round(budget.targetCarbsG - budget.consumedCarbsG);
  const eatenList = todayEntries.length
    ? todayEntries.map((e) => `${e.name}(${e.calories}kcal)`).join('、')
    : '今日尚未記錄任何餐點';

  const prompt = `你是一位非常了解台灣便利商店（7-11、全家）、外食與居家簡易備餐的臨床營養師。
請根據使用者當下剩餘熱量與 P/F/C 三大營養素缺口，搭配其個人飲食偏好，規劃「3 組」具體、在台灣超商立即買得到或居家 5 分鐘可準備的缺口補齊組合！

【今日營養缺口狀態】
- 今日目標總熱量：${budget.targetCalories} kcal
- 已攝取熱量：${budget.consumedCalories} kcal
- 剩餘熱量預算：${budget.remainingCalories} kcal（若為負數，請提供極輕量低卡／純補蛋白方案）
- 蛋白質缺口：${remainP} g（已吃 ${Math.round(budget.consumedProteinG)} / 目標 ${budget.targetProteinG} g）
- 脂肪缺口：${remainF} g（已吃 ${Math.round(budget.consumedFatG)} / 目標 ${budget.targetFatG} g）
- 碳水缺口：${remainC} g（已吃 ${Math.round(budget.consumedCarbsG)} / 目標 ${budget.targetCarbsG} g）
- 今日已吃餐點：${eatenList}

【使用者飲食偏好】
${dietaryPreferences || '無特別限制，偏向均衡健康台灣超商與居家簡易備餐'}

【輸出要求】
1. 提供 3 組不同管道的補齊組合（例如：第 1 組台灣 7-11／全家超商立買組合、第 2 組居家簡易備餐組合、第 3 組台灣健康外食／自助餐組合），優先精準貼合剩餘熱量與蛋白質缺口。
2. 每組必須清楚寫出具體搭配品項與份量（comboDetails），以及合理估算的重量（estimatedWeightGrams）、熱量（calories）與蛋白質/脂肪/碳水（g）。
3. 說明推薦理由（reason），明確指出能補上多少蛋白質／熱量缺口。`;

  const schema = {
    type: 'OBJECT',
    properties: {
      adviceSummary: { type: 'STRING' },
      recommendations: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            channelTag: { type: 'STRING' },
            comboDetails: { type: 'STRING' },
            estimatedWeightGrams: { type: 'NUMBER' },
            calories: { type: 'INTEGER' },
            proteinGrams: { type: 'NUMBER' },
            fatGrams: { type: 'NUMBER' },
            carbsGrams: { type: 'NUMBER' },
            reason: { type: 'STRING' }
          },
          required: [
            'title',
            'channelTag',
            'comboDetails',
            'estimatedWeightGrams',
            'calories',
            'proteinGrams',
            'fatGrams',
            'carbsGrams',
            'reason'
          ]
        }
      }
    },
    required: ['adviceSummary', 'recommendations']
  };

  const requestBody = buildTextRequestBody(prompt, schema, 0.5);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  const cleaned = stripMarkdownCodeFences(rawJsonText);
  let root;
  try {
    root = JSON.parse(cleaned);
  } catch (err) {
    throw new GeminiApiError(
      'AI 下一餐推薦解析失敗',
      `無法解析推薦 JSON：\n${err.message}\n\n模型：${usedModel}\n\n原始內容：\n${cleaned}`
    );
  }

  const recs = Array.isArray(root.recommendations)
    ? root.recommendations.slice(0, 3).map((r) => ({
        title: String(r?.title || '').trim(),
        channelTag: String(r?.channelTag || '台灣外食').trim(),
        comboDetails: String(r?.comboDetails || '').trim(),
        estimatedWeightGrams: Math.max(10, Number(r?.estimatedWeightGrams) || 350),
        calories: Math.max(0, Math.round(Number(r?.calories) || 0)),
        proteinGrams: Math.max(0, Number(r?.proteinGrams) || 0),
        fatGrams: Math.max(0, Number(r?.fatGrams) || 0),
        carbsGrams: Math.max(0, Number(r?.carbsGrams) || 0),
        reason: String(r?.reason || '').trim()
      })).filter((r) => r.title)
    : [];

  if (recs.length === 0) {
    throw new GeminiApiError(
      '未能產生下一餐推薦',
      `模型未回傳有效的餐點建議。\n\n模型：${usedModel}\n原始內容：\n${cleaned}`
    );
  }

  return {
    adviceSummary: String(root.adviceSummary || '').trim(),
    recommendations: recs,
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel
  };
}

// ============================================================================
// 5. Fitness / Health Screenshot Sync (Apple Health, Apple Fitness, Garmin)
// ============================================================================

export async function analyzeFitnessScreenshot({
  apiKey,
  modelId,
  imageBase64,
  imageDataUrl,
  mimeType = 'image/jpeg',
  onStatusUpdate = null
}) {
  const prompt = `你是一位專業的穿戴裝置與健康數據辨識專家。請仔細判讀這張來自「Apple 健康（Apple Health）」、「Apple 健身（Apple Fitness / 活動圓環）」或「Garmin Connect」的每日總覽或運動紀錄截圖，並輸出嚴格符合 JSON Schema 的繁體中文結構化資料。

判讀原則：
1. steps：今日總步數（整數；若畫面未顯示步數請填 0）。
2. activeKcal：今日「動態能量 / 活動消耗 / Active Calories / Move」熱量（kcal 整數；若僅有運動單項消耗且無當日總活動量，可填入或填 0）。
3. totalKcal：今日「總消耗熱量 / Total Calories / 靜息＋動態總能量」（kcal 整數；注意區分「動態能量 activeKcal」與「總消耗 totalKcal」，若畫面僅顯示動態能量而沒有總消耗，totalKcal 務必填 0）。
4. weightKg：若畫面中有顯示體重（kg；若為磅 lb 請乘以 0.453592 換算成 kg），填入數值；未出現則填 0。
5. workouts：若畫面中有列出「體能訓練 / 運動項目」明細（例如：室內跑步、肌力訓練、室外步行、騎單車等），請逐筆列出名稱（name）、類型（workoutType）、分鐘數（durationMin）與消耗熱量（caloriesKcal）；若畫面無獨立運動清單請回傳空陣列 []。
6. sourceApp：辨識來源 App 名稱（如「Apple 健身」、「Apple 健康」、「Garmin Connect」或「運動截圖」）。
7. summary：用一句簡短繁體中文總結辨識到的關鍵數據。`;

  const schema = {
    type: 'OBJECT',
    properties: {
      sourceApp: { type: 'STRING' },
      summary: { type: 'STRING' },
      steps: { type: 'INTEGER' },
      activeKcal: { type: 'INTEGER' },
      totalKcal: { type: 'INTEGER' },
      weightKg: { type: 'NUMBER' },
      workouts: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            workoutType: { type: 'STRING' },
            durationMin: { type: 'INTEGER' },
            caloriesKcal: { type: 'INTEGER' }
          },
          required: ['name', 'workoutType', 'durationMin', 'caloriesKcal']
        }
      }
    },
    required: ['sourceApp', 'summary', 'steps', 'activeKcal', 'totalKcal', 'weightKg', 'workouts']
  };

  const requestBody = buildMultimodalRequestBody(prompt, imageBase64, mimeType, schema);
  const { usedModel, wasAutoSwitched, switchReason, modelDisplayLabel, rawJsonText } =
    await executeGenerateContentWithRetry({
      apiKey,
      initialModelId: modelId,
      requestBody,
      onStatusUpdate
    });

  const cleaned = stripMarkdownCodeFences(rawJsonText);
  let root;
  try {
    root = JSON.parse(cleaned);
  } catch (err) {
    throw new GeminiApiError(
      '運動截圖 AI 解析失敗',
      `無法解析 JSON：\n${err.message}\n\n模型：${usedModel}\n\n原始內容：\n${cleaned}`
    );
  }

  const positiveIntOrNull = (val) => {
    const n = Math.round(Number(val) || 0);
    return n > 0 ? n : null;
  };
  const weightRaw = Number(root.weightKg) || 0;
  const weightKg = weightRaw > 20 && weightRaw < 300 ? Math.round(weightRaw * 10) / 10 : null;

  const workouts = Array.isArray(root.workouts)
    ? root.workouts
        .map((w) => ({
          selected: true,
          name: String(w?.name || '').trim(),
          workoutType: String(w?.workoutType || '同步運動').trim(),
          durationMin: Math.max(1, Math.round(Number(w?.durationMin) || 20)),
          caloriesKcal: Math.max(1, Math.round(Number(w?.caloriesKcal) || 0)),
          includedInActiveKcal: true
        }))
        .filter((w) => w.name && w.caloriesKcal > 0)
    : [];

  return {
    sourceApp: String(root.sourceApp || '運動截圖').trim(),
    summary: String(root.summary || '已完成截圖運動數據辨識').trim(),
    steps: positiveIntOrNull(root.steps),
    activeKcal: positiveIntOrNull(root.activeKcal),
    totalKcal: positiveIntOrNull(root.totalKcal),
    weightKg,
    workouts,
    imageDataUrl,
    syncSource: 'SCREENSHOT_AI',
    modelUsed: usedModel,
    wasAutoSwitched,
    switchReason,
    modelDisplayLabel
  };
}
