'use strict';
const { z } = require('zod');
module.exports = { batch: z.object({ items: z.array(z.object({}).passthrough()).min(1).max(50) }) };
