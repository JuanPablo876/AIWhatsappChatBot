// ===========================================
// Database Migration Script
// ===========================================
// Run with: npm run db:migrate

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { join } from 'path';
import dotenv from 'dotenv';

dotenv.config();

async function migrate() {
  console.log('🗄️  Starting database migration...\n');
  
  // Validate environment
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  
  if (!supabaseUrl || !supabaseKey) {
    console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    console.error('   Make sure your .env file is configured correctly.');
    process.exit(1);
  }
  
  // Create Supabase client
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  
  try {
    // Read migration SQL - use process.cwd() for compatibility
    const migrationPath = join(process.cwd(), 'src', 'database', 'migration.sql');
    const migrationSql = readFileSync(migrationPath, 'utf-8');
    
    console.log('📄 Migration SQL loaded from:', migrationPath);
    console.log('\n⚠️  Note: For security, SQL migrations should be run directly');
    console.log('   in the Supabase SQL Editor at:');
    console.log(`   ${supabaseUrl.replace('.supabase.co', '')}/project/sql\n`);
    
    // Try to verify tables exist
    console.log('🔍 Checking existing tables...\n');
    
    const { error: convError } = await supabase
      .from('conversations')
      .select('id')
      .limit(1);
    
    if (convError && convError.code === '42P01') {
      console.log('❌ Table "conversations" does not exist.');
      console.log('\n📋 Please run the following SQL in Supabase SQL Editor:\n');
      console.log('─'.repeat(60));
      console.log(migrationSql);
      console.log('─'.repeat(60));
      process.exit(1);
    } else if (convError) {
      console.error('Error checking tables:', convError.message);
    } else {
      console.log('✅ Table "conversations" exists');
    }
    
    const { error: msgError } = await supabase
      .from('messages')
      .select('id')
      .limit(1);
    
    if (msgError && msgError.code === '42P01') {
      console.log('❌ Table "messages" does not exist.');
      console.log('\n📋 Please run the migration SQL in Supabase SQL Editor.');
      process.exit(1);
    } else if (msgError) {
      console.error('Error checking tables:', msgError.message);
    } else {
      console.log('✅ Table "messages" exists');
    }
    
    console.log('\n🎉 Database is ready!');
    
  } catch (error) {
    console.error('Migration error:', error);
    process.exit(1);
  }
}

migrate();
