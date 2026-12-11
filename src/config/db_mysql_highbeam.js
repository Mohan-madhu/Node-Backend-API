const mysql = require("mysql2");
const base = require("./dbBase_Mysql");

const config = {
  host: base.host,
  port: base.port,
  user: process.env.MYSQL_P_HIGHBEAM_USER,
  password: process.env.MYSQL_P_HIGHBEAM_PASSWORD,
  database: process.env.MYSQL_P_HIGHBEAM_NAME
};

/* Create pool */
const pool = mysql.createPool(config);

/* Promise wrapper */
const dbPool = pool.promise();

/* Test connection */
pool.getConnection((err, connection) => {
  if (err) {
    console.error(" MySQL HIGHBEAM Connection Error:", err.message);
  } else {
    console.log(" MySQL Connected (HighBeam DB)");
    connection.release();
  }
});

/* Pool error listener */
pool.on("error", err => {
  console.error(" MySQL HIGHBEAM Pool Error", err);
});

/* Export promise pool directly */
module.exports = dbPool;