// Values controller
// routes/API/ConstructionDelivery/Values.js
const express = require('express');
const router = express.Router();

/**
 * =========================
 * SAMPLE / DUMMY CONTROLLER
 * =========================
 */

// GET all
router.get('/', (req, res) => {
  res.json({ Response: ['value1', 'value2'] });
});

// GET by id
router.get('/:id', (req, res) => {
  res.json({ Response: 'value' });
});

// POST
router.post('/', (req, res) => {
  res.json({ message: 'POST received', RequestBody: req.body });
});

// PUT
router.put('/:id', (req, res) => {
  res.json({
    message: 'PUT received',
    id: req.params.id,
    RequestBody: req.body,
  });
});

// DELETE
router.delete('/:id', (req, res) => {
  res.json({
    message: 'DELETE received',
    id: req.params.id,
  });
});

module.exports = router;
