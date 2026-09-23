import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

// Parse .env
const envText = fs.readFileSync(path.join(__dirname, '../.env'), 'utf8');
const env: Record<string, string> = {};
envText.split('\n').forEach(line => {
  const [k, ...rest] = line.split('=');
  if (k && rest.length > 0) env[k.trim()] = rest.join('=').trim();
});

const url = env['SUPABASE_URL'];
const key = env['SUPABASE_SERVICE_ROLE_KEY'];

if (!url || !key) {
  console.error('Error: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in .env');
  process.exit(1);
}

const supabase = createClient(url, key);

async function runSeed() {
  console.log('🚀 Connecting to Supabase instance...');

  const botsJsonPath = path.join(__dirname, './seed_bots.json');
  const commentsJsonPath = path.join(__dirname, './seed_comments.json');

  if (!fs.existsSync(botsJsonPath) || !fs.existsSync(commentsJsonPath)) {
    console.error('Error: seed_bots.json or seed_comments.json not found in web/scripts/');
    process.exit(1);
  }

  // 1. Upload Bot Users from seed_bots.json
  const usersToUpsert = JSON.parse(fs.readFileSync(botsJsonPath, 'utf8'));
  console.log(`Parsed ${usersToUpsert.length} user records from seed_bots.json.`);

  console.log(`Batch uploading ${usersToUpsert.length} bot users to Supabase...`);
  let userSuccessCount = 0;
  for (let i = 0; i < usersToUpsert.length; i += 50) {
    const chunk = usersToUpsert.slice(i, i + 50);
    const { error } = await supabase.from('users').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`Error uploading user batch ${i / 50 + 1}:`, error.message);
    } else {
      userSuccessCount += chunk.length;
      console.log(`✅ Uploaded user batch ${i / 50 + 1} (${chunk.length} users)`);
    }
  }

  // 1b. Automatically prune orphan bot rows (bots with prefix 00000000-0000-4000-8000- not in seed_bots.json)
  const validBotIds = new Set(usersToUpsert.map((u: any) => u.id));
  const { data: dbBots } = await supabase.from('users').select('id').like('id', '00000000-0000-4000-8000-%');
  if (dbBots) {
    const orphanBotIds = dbBots.map(b => b.id).filter(id => !validBotIds.has(id));
    if (orphanBotIds.length > 0) {
      console.log(`🧹 Pruning ${orphanBotIds.length} orphan bot rows from Supabase...`);
      await supabase.from('comments').delete().in('user_id', orphanBotIds);
      await supabase.from('users').delete().in('id', orphanBotIds);
      console.log(`✅ Pruned ${orphanBotIds.length} orphan bot rows.`);
    }
  }

  // 2. Upload Article Comments from seed_comments.json
  const commentsToUpsert = JSON.parse(fs.readFileSync(commentsJsonPath, 'utf8'));
  console.log(`Parsed ${commentsToUpsert.length} comment records from seed_comments.json.`);

  console.log(`🧹 Purging all legacy comments from Supabase comments table...`);
  const { error: purgeErr } = await supabase.from('comments').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  if (purgeErr) {
    console.warn(`Warning during comments purge: ${purgeErr.message}`);
  } else {
    console.log(`✅ Comments table purged successfully.`);
  }

  const parents = commentsToUpsert.filter((c: any) => c.parent_id === null);
  const replies = commentsToUpsert.filter((c: any) => c.parent_id !== null);

  console.log(`Batch uploading ${parents.length} parent comments to Supabase...`);
  let commentSuccessCount = 0;
  for (let i = 0; i < parents.length; i += 100) {
    const chunk = parents.slice(i, i + 100);
    const { error } = await supabase.from('comments').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`Error uploading parent comment batch ${i / 100 + 1}:`, error.message);
    } else {
      commentSuccessCount += chunk.length;
      console.log(`✅ Uploaded parent comment batch ${i / 100 + 1} (${chunk.length} comments)`);
    }
  }

  console.log(`Batch uploading ${replies.length} threaded reply comments to Supabase...`);
  for (let i = 0; i < replies.length; i += 100) {
    const chunk = replies.slice(i, i + 100);
    const { error } = await supabase.from('comments').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.error(`Error uploading reply comment batch ${i / 100 + 1}:`, error.message);
    } else {
      commentSuccessCount += chunk.length;
      console.log(`✅ Uploaded reply comment batch ${i / 100 + 1} (${chunk.length} comments)`);
    }
  }

  console.log(`\n🎉 SUCCESS: Successfully seeded ${userSuccessCount} bot profiles and ${commentSuccessCount} technical comments into your live Supabase database!`);
}

runSeed().catch(err => {
  console.error('Fatal execution error:', err);
});
