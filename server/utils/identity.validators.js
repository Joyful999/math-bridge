'use strict';
const { z } = require('zod');
const scopes = z.array(z.string().max(30)).max(10).optional();
module.exports = {
  decide: z.object({ scopes }),
  permission: z.object({ scope: z.string().max(30), enabled: z.boolean() }),
  transfer: z.object({ from_relationship_id: z.number().int().positive(), scopes }),
  code: z.object({ code: z.string().trim().min(6).max(20) }),
};
