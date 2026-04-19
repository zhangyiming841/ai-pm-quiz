#!/usr/bin/env node

// ============================================================================
// AI PM Quiz — Feishu Delivery Script
// ============================================================================
// Reads the correct day's content bank JSON (rotating weekly, day 1-7),
// builds a Feishu interactive card, and POSTs to the quiz webhook.
//
// Usage:
//   node send-quiz.js morning   — sends the morning session card
//   node send-quiz.js afternoon — sends the afternoon session card
//
// Environment variables:
//   FEISHU_WEBHOOK_QUIZ  — Feishu webhook URL
// ============================================================================

import { readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---- Config ----------------------------------------------------------------

const WEBHOOK = process.env.FEISHU_WEBHOOK_QUIZ;
const SESSION = process.argv[2] || 'morning'; // 'morning' or 'afternoon'

if (!WEBHOOK) {
  console.error('❌ Missing FEISHU_WEBHOOK_QUIZ environment variable');
  process.exit(1);
}

// ---- Day rotation ----------------------------------------------------------
// Get current day of week in China Standard Time (UTC+8)
// Returns 1-7 (maps to day1..day7 content bank files)

function getChinaDay() {
  const now = new Date();
  // Offset to CST (UTC+8)
  const cstOffset = 8 * 60 * 60 * 1000;
  const cstDate = new Date(now.getTime() + cstOffset);
  // getUTCDay(): 0=Sun, 1=Mon, ..., 6=Sat
  // We want: Mon=1, Tue=2, ..., Sun=7
  const utcDay = cstDate.getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

// ---- Load content ----------------------------------------------------------

async function loadContent(day, session) {
  const filename = `day${day}-${session}.json`;
  const filePath = join(__dirname, 'content-bank', filename);
  const raw = await readFile(filePath, 'utf-8');
  return JSON.parse(raw);
}

// ---- Category icons --------------------------------------------------------

const CATEGORY_ICON = {
  A: '⚙️', // 技术概念
  B: '🎨', // AI 产品设计
  C: '📊', // 数据/指标
  D: '🎤', // 面试题实战
  E: '🌐', // 竞品/行业
};

const CATEGORY_NAME = {
  A: '技术概念',
  B: '产品设计',
  C: '数据指标',
  D: '面试实战',
  E: '竞品行业',
};

// ---- Card builder ----------------------------------------------------------

function buildCard(data, session) {
  const isMorning = session === 'morning';
  const headerColor = isMorning ? 'turquoise' : 'orange';
  const sessionLabel = isMorning ? '☀️ 早间学习' : '🌇 下午刷题';
  const dayLabel = `Day ${data.day}`;

  const elements = [];

  // ── Knowledge Points ──────────────────────────────────────────────────────
  elements.push({
    tag: 'div',
    text: {
      tag: 'lark_md',
      content: `**📚 知识点精讲**`,
    },
  });

  for (const kp of data.knowledge_points) {
    const icon = CATEGORY_ICON[kp.category] || '📌';
    const catName = CATEGORY_NAME[kp.category] || kp.category;

    elements.push({ tag: 'hr' });

    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `${icon} **【${catName}】${kp.title}**\n\n${kp.explanation}`,
      },
    });

    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'lark_md',
          content: `💡 PM 视角：${kp.pm_perspective}`,
        },
      ],
    });

    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'lark_md',
          content: `🧠 记忆口诀：${kp.memory_hook}`,
        },
      ],
    });
  }

  // ── Interview Questions ───────────────────────────────────────────────────
  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'div',
    text: {
      tag: 'lark_md',
      content: `**🎤 面试题实战**`,
    },
  });

  for (let i = 0; i < data.interview_questions.length; i++) {
    const q = data.interview_questions[i];
    const typeLabel = q.type === 'Case Study' ? '🗂️ Case Study' :
                      q.type === 'Behavioral' ? '👤 Behavioral' :
                      q.type === '技术追问'   ? '🔍 技术追问' :
                      q.type === '数据/指标'  ? '📊 数据指标' :
                      '💬 产品设计';

    elements.push({ tag: 'hr' });

    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**Q${i + 1} ${typeLabel}**\n${q.question}`,
      },
    });

    const keyPointsText = q.key_points.map((p, idx) => `${idx + 1}. ${p}`).join('\n');

    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**回答框架：** ${q.framework}\n\n**关键点：**\n${keyPointsText}`,
      },
    });

    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'lark_md',
          content: `⚠️ 避坑提示：${q.trap}`,
        },
      ],
    });
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'lark_md',
        content: `📅 ${dayLabel} · 主题：${data.theme} · 持续练习，面试加油！`,
      },
    ],
  });

  return {
    msg_type: 'interactive',
    card: {
      header: {
        title: {
          tag: 'plain_text',
          content: `${sessionLabel} · AI PM 面试特训 · ${data.theme}`,
        },
        template: headerColor,
      },
      elements,
    },
  };
}

// ---- Send to Feishu --------------------------------------------------------

async function sendToFeishu(card) {
  const res = await fetch(WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(card),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Feishu API error ${res.status}: ${text}`);
  }

  const json = await res.json();
  if (json.code !== 0) {
    throw new Error(`Feishu returned error code ${json.code}: ${json.msg}`);
  }

  return json;
}

// ---- Main ------------------------------------------------------------------

async function main() {
  const day = getChinaDay();
  console.log(`📅 China day of week: ${day}, session: ${SESSION}`);

  const data = await loadContent(day, SESSION);
  console.log(`📖 Loaded: day${day}-${SESSION}.json (theme: ${data.theme})`);

  const card = buildCard(data, SESSION);
  await sendToFeishu(card);

  console.log(`✅ Successfully sent ${SESSION} quiz to Feishu!`);
}

main().catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
