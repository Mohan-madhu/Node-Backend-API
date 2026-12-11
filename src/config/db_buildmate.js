// src/config/dbDear.js
const sql  = require('mssql');
const base = require('./dbBase');

const config = {
  user:     process.env.DB_BUILDMATE_USER,
  password: process.env.DB_BUILDMATE_PASS,
  server:   base.server,
  database: process.env.DB_BUILDMATE_NAME,
  port:     base.port,
  options:  base.options
};

const pool       = new sql.ConnectionPool(config);
const poolConnect = pool.connect();
pool.on('error', err => console.error('Build Mate SQL Pool Error', err));

module.exports = { sql, pool, poolConnect };
