const express = require('express');
const cors = require('cors');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());

// In-memory "database"
let items = [
  { id: 1, name: 'Vintage Camera', currentBid: 50 },
  { id: 2, name: 'Antique Clock', currentBid: 120 },
  { id: 3, name: 'Signed Guitar', currentBid: 300 }
];

// GET all items
app.get('/api/items', (req, res) => {
  res.json(items);
});

// GET single item
app.get('/api/items/:id', (req, res) => {
  const item = items.find(i => i.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Item not found' });
  res.json(item);
});

// POST a bid
app.post('/api/items/:id/bid', (req, res) => {
  const item = items.find(i => i.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const { amount } = req.body;
  if (typeof amount !== 'number' || amount <= item.currentBid) {
    return res.status(400).json({ error: 'Bid must be higher than current bid' });
  }

  item.currentBid = amount;
  res.json(item);
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
