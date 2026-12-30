const USER_SKILLS_KEY = 'job_radar_user_skills_v1';
const GROQ_KEY_STORAGE = 'job_radar_groq_key';

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseSkillsInput(raw) {
  if (Array.isArray(raw)) {
    return [
      ...new Map(
        raw
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .map((s) => [s.toLowerCase(), s])
      ).values(),
    ];
  }
  if (typeof raw !== 'string') return [];
  return [
    ...new Map(
      raw
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => [s.toLowerCase(), s])
    ).values(),
  ];
}

export function getUserSkills() {
  try {
    const raw = window.localStorage.getItem(USER_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parseSkillsInput(parsed);
  } catch {
    return [];
  }
}

export function saveUserSkills(rawOrList) {
  const list = parseSkillsInput(rawOrList);
  try {
    window.localStorage.setItem(USER_SKILLS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
  return list;
}

export function getGroqKey() {
  try {
    return (window.localStorage.getItem(GROQ_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function saveGroqKey(key) {
  const trimmed = (key || '').trim();
  try {
    if (trimmed) {
      window.localStorage.setItem(GROQ_KEY_STORAGE, trimmed);
    } else {
      window.localStorage.removeItem(GROQ_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
  return trimmed;
}

export function clearGroqKey() {
  try {
    window.localStorage.removeItem(GROQ_KEY_STORAGE);
  } catch {
    // ignore storage errors
  }
}

const skillRegexCache = new Map();

function getSkillRegex(skill) {
  const norm = (skill || '').trim().toLowerCase();
  if (!norm) return null;
  let cached = skillRegexCache.get(norm);
  if (!cached) {
    const escaped = escapeRegExp(norm);
    cached = new RegExp(`(^|[^a-zA-Z0-9])${escaped}($|[^a-zA-Z0-9])`, 'i');
    if (skillRegexCache.size > 200) {
      skillRegexCache.clear();
    }
    skillRegexCache.set(norm, cached);
  }
  return cached;
}

function skillMatchesText(skill, text) {
  if (!skill || !text) return false;
  const re = getSkillRegex(skill);
  return re ? re.test(text) : false;
}

/**
 * Compare user skills against a job's extracted skills array and jd_snippet.
 * Returns { matched, missing, total, scorePct }.
 */
export function matchJobSkills(job, userSkills) {
  const skills = Array.isArray(userSkills) ? userSkills : [];
  if (skills.length === 0 || !job) {
    return { matched: [], missing: [], total: 0, scorePct: 0 };
  }

  const jobSkills = Array.isArray(job.skills)
    ? job.skills.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const jdText = `${job.title || ''} ${job.jd_snippet || ''} ${jobSkills.join(' ')}`;

  const matched = [];
  const missing = [];

  if (jobSkills.length > 0) {
    for (const jSkill of jobSkills) {
      const hit = skills.some(
        (u) =>
          u.toLowerCase() === jSkill.toLowerCase() ||
          skillMatchesText(u, jSkill) ||
          skillMatchesText(jSkill, u)
      );
      if (hit) matched.push(jSkill);
      else missing.push(jSkill);
    }
    // Also detect user skills mentioned in jd_snippet but omitted from job.skills
    for (const uSkill of skills) {
      const alreadyAccounted = matched.some(
        (m) => m.toLowerCase() === uSkill.toLowerCase() || skillMatchesText(uSkill, m)
      );
      if (!alreadyAccounted && skillMatchesText(uSkill, job.jd_snippet || '')) {
        matched.push(uSkill);
      }
    }
  } else {
    for (const uSkill of skills) {
      if (skillMatchesText(uSkill, jdText)) {
        matched.push(uSkill);
      }
    }
  }

  const total = matched.length + missing.length;
  const scorePct = total > 0 ? Math.round((matched.length / total) * 100) : 0;
  return { matched, missing, total, scorePct };
}

async function callGroqChat(apiKey, model, prompt) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are a concise India early-career resume coach. Return strict JSON with keys: strongest_match, key_gap, resume_bullet. Each value must be a single sharp sentence.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq HTTP ${res.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(content);
  return {
    strongest_match: String(parsed.strongest_match || '').trim(),
    key_gap: String(parsed.key_gap || '').trim(),
    resume_bullet: String(parsed.resume_bullet || '').trim(),
    model,
  };
}

export async function analyzeFitWithGroq({ apiKey, userSkills, job }) {
  const key = (apiKey || '').trim();
  if (!key) throw new Error('Please paste your free Groq API key first.');
  if (!job) throw new Error('No job selected.');

  const prompt = [
    `Candidate Skills: ${(userSkills || []).join(', ') || 'Not specified'}`,
    `Job Title: ${job.title || ''}`,
    `Company: ${job.company || ''}`,
    `Role Track: ${job.track || ''} (${job.role_type || 'Full-Time'})`,
    `Detected Job Skills: ${(job.skills || []).join(', ') || 'None listed'}`,
    `JD Snippet: ${(job.jd_snippet || '').slice(0, 420)}`,
    'Return JSON strictly as {"strongest_match": "...", "key_gap": "...", "resume_bullet": "..."}.',
  ].join('\n');

  try {
    return await callGroqChat(key, 'openai/gpt-oss-20b', prompt);
  } catch (err) {
    // Fallback to llama-3.1-8b-instant if primary model is unavailable/rate-limited
    if (String(err.message || '').includes('401')) throw err;
    return await callGroqChat(key, 'llama-3.1-8b-instant', prompt);
  }
}
