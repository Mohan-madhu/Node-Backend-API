require("dotenv").config(); // load .env once

module.exports = {
  host: process.env.DB_MYSQL_HOST,
  port: parseInt(process.env.DB_MYSQL_PORT, 10) || 3306
};