    require('dotenv').config();
    const app  = require('./app');
    const port = process.env.PORT || 15000;
    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
      if (process.env.GROCERY_AUTO_REFUNDS === 'true') {
        require('./routes/dearbasket/groceryRefunds').startWorker();
      }
    });
