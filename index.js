require('dotenv').config();
const { Client, Events, GatewayIntentBits, MessageFlags, REST, Routes, SlashCommandBuilder } = require('discord.js');

const EPHEMERAL = { flags: MessageFlags.Ephemeral };
const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 };
const RIGHT_ASSOCIATIVE = new Set(['^']);
const MAX_EXPONENT = 1000;
const INVALID = 'تعبير غير صالح. المسموح: أرقام و + - * / % ^ والأقواس.';

function applyOperator(op, a, b) {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/':
    case '%':
      if (b === 0) throw new Error('القسمة على صفر غير مسموحة.');
      return op === '/' ? a / b : a % b;
    case '^':
      if (Math.abs(b) > MAX_EXPONENT) throw new Error('الأس كبير جداً.');
      return a ** b;
    default: throw new Error(INVALID);
  }
}

function evaluate(source) {
  if (/\d\s+[\d.]/.test(source)) throw new Error(INVALID);
  const expr = source.replace(/\s+/g, '');
  const tokens = expr.match(/\d*\.?\d+|[()+\-*/%^]/g);
  if (!tokens || tokens.join('') !== expr) throw new Error(INVALID);

  const output = [];
  const ops = [];
  let expectOperand = true;
  let negate = false;

  for (const t of tokens) {
    if (expectOperand && t === '-') {
      negate = !negate;
    } else if (/^\.?\d/.test(t)) {
      if (!expectOperand) throw new Error(INVALID);
      output.push(negate ? -Number(t) : Number(t));
      negate = false;
      expectOperand = false;
    } else if (t === '(') {
      if (!expectOperand || negate) throw new Error(INVALID);
      ops.push(t);
    } else if (t === ')') {
      if (expectOperand) throw new Error(INVALID);
      while (ops.length && ops.at(-1) !== '(') output.push(ops.pop());
      if (!ops.length) throw new Error('الأقواس غير متوازنة.');
      ops.pop();
    } else {
      if (expectOperand) throw new Error(INVALID);
      while (ops.length && ops.at(-1) !== '(') {
        const top = ops.at(-1);
        const higher = PRECEDENCE[top] > PRECEDENCE[t];
        const sameLeft = PRECEDENCE[top] === PRECEDENCE[t] && !RIGHT_ASSOCIATIVE.has(t);
        if (!higher && !sameLeft) break;
        output.push(ops.pop());
      }
      ops.push(t);
      expectOperand = true;
    }
  }

  if (expectOperand || negate) throw new Error(INVALID);
  while (ops.length) {
    const op = ops.pop();
    if (op === '(') throw new Error('الأقواس غير متوازنة.');
    output.push(op);
  }

  const stack = [];
  for (const item of output) {
    if (typeof item === 'number') {
      stack.push(item);
      continue;
    }
    const b = stack.pop();
    const a = stack.pop();
    stack.push(applyOperator(item, a, b));
  }
  if (stack.length !== 1 || !Number.isFinite(stack[0])) throw new Error('نتيجة غير صالحة.');
  return stack[0];
}

const commands = [
  new SlashCommandBuilder()
    .setName('calc')
    .setDescription('حساب تعبير رياضي')
    .addStringOption((o) => o.setName('expression').setDescription('مثال: (2 + 3) * 4 ^ 2').setMaxLength(100).setRequired(true)),
].map((c) => c.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  const rest = new REST().setToken(process.env.DISCORD_TOKEN);
  const route = process.env.GUILD_ID
    ? Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID)
    : Routes.applicationCommands(process.env.CLIENT_ID);
  await rest.put(route, { body: commands });
  console.log('Slash commands registered');
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand() || i.commandName !== 'calc') return;
  const expression = i.options.getString('expression', true).trim();
  try {
    const result = evaluate(expression);
    await i.reply({ content: `\`${expression}\` = ${Number(result.toFixed(10))}`, allowedMentions: { parse: [] } });
  } catch (err) {
    await i.reply({ content: err.message, ...EPHEMERAL });
  }
});

if (!process.env.DISCORD_TOKEN) throw new Error('ضع DISCORD_TOKEN في ملف .env');
client.login(process.env.DISCORD_TOKEN);
