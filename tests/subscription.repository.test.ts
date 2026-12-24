import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { InMemorySubscriptionRepository } from '../src/repositories/subscription.repository';
import { ValidationError } from '../src/domain/errors';

describe('InMemorySubscriptionRepository', () => {
  let repo: InMemorySubscriptionRepository;

  beforeEach(() => {
    repo = new InMemorySubscriptionRepository();
  });

  describe('Create', () => {
    it('creates a subscription with all required fields, assigning id sub_1, createdAt, and updatedAt', () => {
      const sub = repo.create({
        name: 'Netflix Premium',
        amountPaise: 64900,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.strictEqual(sub.id, 'sub_1');
      assert.strictEqual(sub.name, 'Netflix Premium');
      assert.strictEqual(sub.amountPaise, 64900);
      assert.strictEqual(sub.currency, 'INR');
      assert.strictEqual(sub.frequency, 'MONTHLY');
      assert.strictEqual(sub.startDate, '2026-10-01');
      assert.strictEqual(sub.accountId, 'acc_1');
      assert.strictEqual(sub.status, 'ACTIVE');
      assert.ok(sub.createdAt);
      assert.ok(sub.updatedAt);
      assert.strictEqual(sub.createdAt, sub.updatedAt);
    });

    it('defaults currency to INR when omitted', () => {
      const sub = repo.create({
        name: 'Spotify',
        amountPaise: 11900,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.strictEqual(sub.currency, 'INR');
    });

    it('defaults status to ACTIVE when omitted', () => {
      const sub = repo.create({
        name: 'Gym Membership',
        amountPaise: 200000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.strictEqual(sub.status, 'ACTIVE');
    });

    it('preserves explicit null merchantId, categoryId, and endDate', () => {
      const sub = repo.create({
        name: 'Generic Service',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1',
        merchantId: null,
        categoryId: null,
        endDate: null
      });

      assert.strictEqual(sub.merchantId, null);
      assert.strictEqual(sub.categoryId, null);
      assert.strictEqual(sub.endDate, null);
    });

    it('preserves undefined merchantId, categoryId, and endDate without coercing to null', () => {
      const sub = repo.create({
        name: 'Unspecified Service',
        amountPaise: 30000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.strictEqual(sub.merchantId, undefined);
      assert.strictEqual(sub.categoryId, undefined);
      assert.strictEqual(sub.endDate, undefined);
    });

    it('rejects amountPaise = 0 with ValidationError', () => {
      assert.throws(
        () => {
          repo.create({
            name: 'Free Trial',
            amountPaise: 0,
            frequency: 'MONTHLY',
            startDate: '2026-10-01',
            accountId: 'acc_1'
          });
        },
        (err: any) => err instanceof ValidationError && /positive integer/i.test(err.message)
      );
    });

    it('rejects amountPaise < 0 with ValidationError', () => {
      assert.throws(
        () => {
          repo.create({
            name: 'Negative Cost',
            amountPaise: -5000,
            frequency: 'MONTHLY',
            startDate: '2026-10-01',
            accountId: 'acc_1'
          });
        },
        (err: any) => err instanceof ValidationError && /positive integer/i.test(err.message)
      );
    });

    it('rejects non-integer amountPaise with ValidationError', () => {
      assert.throws(
        () => {
          repo.create({
            name: 'Float Amount',
            amountPaise: 100.5,
            frequency: 'MONTHLY',
            startDate: '2026-10-01',
            accountId: 'acc_1'
          });
        },
        (err: any) => err instanceof ValidationError && /positive integer/i.test(err.message)
      );
    });

    it('rejects empty name with ValidationError', () => {
      assert.throws(
        () => {
          repo.create({
            name: '',
            amountPaise: 50000,
            frequency: 'MONTHLY',
            startDate: '2026-10-01',
            accountId: 'acc_1'
          });
        },
        (err: any) => err instanceof ValidationError && /name is required/i.test(err.message)
      );
    });

    it('rejects whitespace-only name with ValidationError', () => {
      assert.throws(
        () => {
          repo.create({
            name: '   ',
            amountPaise: 50000,
            frequency: 'MONTHLY',
            startDate: '2026-10-01',
            accountId: 'acc_1'
          });
        },
        (err: any) => err instanceof ValidationError && /name is required/i.test(err.message)
      );
    });
  });

  describe('Read', () => {
    it('findById returns the subscription when present, undefined when absent', () => {
      const created = repo.create({
        name: 'Cloud Storage',
        amountPaise: 21900,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      const found = repo.findById(created.id);
      assert.ok(found);
      assert.strictEqual(found.id, created.id);
      assert.strictEqual(found.name, 'Cloud Storage');

      assert.strictEqual(repo.findById('sub_non_existent'), undefined);
    });

    it('findAll returns all created subscriptions', () => {
      repo.create({ name: 'Sub 1', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });
      repo.create({ name: 'Sub 2', amountPaise: 20000, frequency: 'YEARLY', startDate: '2026-10-01', accountId: 'acc_2' });

      const all = repo.findAll();
      assert.strictEqual(all.length, 2);
      assert.strictEqual(all[0].name, 'Sub 1');
      assert.strictEqual(all[1].name, 'Sub 2');
    });

    it('findByAccountId returns only matching subscriptions', () => {
      repo.create({ name: 'Sub Acc 1 A', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });
      repo.create({ name: 'Sub Acc 2', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_2' });
      repo.create({ name: 'Sub Acc 1 B', amountPaise: 30000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });

      const acc1Subs = repo.findByAccountId('acc_1');
      assert.strictEqual(acc1Subs.length, 2);
      assert.strictEqual(acc1Subs[0].name, 'Sub Acc 1 A');
      assert.strictEqual(acc1Subs[1].name, 'Sub Acc 1 B');

      const acc3Subs = repo.findByAccountId('acc_3');
      assert.strictEqual(acc3Subs.length, 0);
    });

    it('findByMerchantId returns only matching subscriptions and ignores null/undefined', () => {
      repo.create({ name: 'Netflix A', amountPaise: 64900, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', merchantId: 'merch_1' });
      repo.create({ name: 'Generic Sub', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', merchantId: null });
      repo.create({ name: 'Unlinked Sub', amountPaise: 30000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });

      const merchSubs = repo.findByMerchantId('merch_1');
      assert.strictEqual(merchSubs.length, 1);
      assert.strictEqual(merchSubs[0].name, 'Netflix A');

      assert.strictEqual(repo.findByMerchantId('').length, 0);
    });

    it('findByCategoryId returns only matching subscriptions and ignores null/undefined', () => {
      repo.create({ name: 'Movie Stream', amountPaise: 64900, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', categoryId: 'cat_entertainment' });
      repo.create({ name: 'Uncategorized Sub', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', categoryId: null });

      const catSubs = repo.findByCategoryId('cat_entertainment');
      assert.strictEqual(catSubs.length, 1);
      assert.strictEqual(catSubs[0].name, 'Movie Stream');
    });

    it('countByAccountId returns correct count', () => {
      repo.create({ name: 'Sub A', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_10' });
      repo.create({ name: 'Sub B', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_10' });

      assert.strictEqual(repo.countByAccountId('acc_10'), 2);
      assert.strictEqual(repo.countByAccountId('acc_99'), 0);
    });
  });

  describe('Update', () => {
    it('update returns undefined when id is absent', () => {
      assert.strictEqual(repo.update('sub_missing', { name: 'New Name' }), undefined);
    });

    it('update applies partial changes without clobbering unpatched fields', () => {
      const created = repo.create({
        name: 'Original Name',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1',
        notes: 'Original Notes'
      });

      const updated = repo.update(created.id, {
        amountPaise: 60000
      });

      assert.ok(updated);
      assert.strictEqual(updated.name, 'Original Name');
      assert.strictEqual(updated.amountPaise, 60000);
      assert.strictEqual(updated.frequency, 'MONTHLY');
      assert.strictEqual(updated.notes, 'Original Notes');
    });

    it('update preserves id and createdAt', () => {
      const created = repo.create({
        name: 'Static Sub',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      const updated = repo.update(created.id, { name: 'Renamed Sub' });
      assert.ok(updated);
      assert.strictEqual(updated.id, created.id);
      assert.strictEqual(updated.createdAt, created.createdAt);
    });

    it('update refreshes updatedAt', async () => {
      const created = repo.create({
        name: 'Time Sub',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      // Brief delay to ensure distinct ISO timestamp
      await new Promise(resolve => setTimeout(resolve, 5));

      const updated = repo.update(created.id, { status: 'PAUSED' });
      assert.ok(updated);
      assert.notStrictEqual(updated.updatedAt, created.updatedAt);
      assert.ok(new Date(updated.updatedAt).getTime() >= new Date(created.updatedAt).getTime());
    });

    it('update with invalid amountPaise throws ValidationError', () => {
      const created = repo.create({
        name: 'Sub',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.throws(
        () => repo.update(created.id, { amountPaise: -100 }),
        ValidationError
      );
      assert.throws(
        () => repo.update(created.id, { amountPaise: 0 }),
        ValidationError
      );
      assert.throws(
        () => repo.update(created.id, { amountPaise: 50.55 }),
        ValidationError
      );
    });

    it('update with empty or whitespace name throws ValidationError', () => {
      const created = repo.create({
        name: 'Valid Name',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.throws(
        () => repo.update(created.id, { name: '' }),
        ValidationError
      );
      assert.throws(
        () => repo.update(created.id, { name: '   ' }),
        ValidationError
      );
    });

    it('update does not re-run default logic', () => {
      const created = repo.create({
        name: 'Custom Currency',
        amountPaise: 50000,
        currency: 'USD',
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1',
        status: 'PAUSED'
      });

      const updated = repo.update(created.id, { name: 'Custom Currency Updated' });
      assert.ok(updated);
      assert.strictEqual(updated.currency, 'USD');
      assert.strictEqual(updated.status, 'PAUSED');
    });

    it('update with merchantId: null sets it to null; with merchantId omitted preserves existing', () => {
      const created = repo.create({
        name: 'Linked Sub',
        amountPaise: 50000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1',
        merchantId: 'merch_99'
      });

      // Omitted in patch -> preserves merch_99
      const patched1 = repo.update(created.id, { name: 'Step 1' });
      assert.strictEqual(patched1?.merchantId, 'merch_99');

      // Explicit null in patch -> sets merchantId to null
      const patched2 = repo.update(created.id, { merchantId: null });
      assert.strictEqual(patched2?.merchantId, null);
    });
  });

  describe('Delete', () => {
    it('delete returns true when removed, false when absent', () => {
      const created = repo.create({
        name: 'Temp Sub',
        amountPaise: 10000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      assert.strictEqual(repo.delete(created.id), true);
      assert.strictEqual(repo.delete(created.id), false);
    });

    it('deleted subscription no longer appears in findById or findAll', () => {
      const created = repo.create({
        name: 'Temp Sub',
        amountPaise: 10000,
        frequency: 'MONTHLY',
        startDate: '2026-10-01',
        accountId: 'acc_1'
      });

      repo.delete(created.id);

      assert.strictEqual(repo.findById(created.id), undefined);
      assert.strictEqual(repo.findAll().length, 0);
    });
  });

  describe('Reference Clearing', () => {
    it('clearMerchantReferences sets merchantId = null on all matching subscriptions and updates updatedAt', async () => {
      const sub1 = repo.create({ name: 'Sub 1', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', merchantId: 'merch_10' });
      const sub2 = repo.create({ name: 'Sub 2', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', merchantId: 'merch_20' });
      const sub3 = repo.create({ name: 'Sub 3', amountPaise: 30000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', merchantId: 'merch_10' });

      await new Promise(r => setTimeout(r, 5));

      const clearedCount = repo.clearMerchantReferences('merch_10');
      assert.strictEqual(clearedCount, 2);

      const updatedSub1 = repo.findById(sub1.id)!;
      const updatedSub2 = repo.findById(sub2.id)!;
      const updatedSub3 = repo.findById(sub3.id)!;

      assert.strictEqual(updatedSub1.merchantId, null);
      assert.ok(new Date(updatedSub1.updatedAt).getTime() >= new Date(sub1.updatedAt).getTime());
      assert.strictEqual(updatedSub2.merchantId, 'merch_20'); // Unchanged
      assert.strictEqual(updatedSub3.merchantId, null);
    });

    it('clearCategoryReferences sets categoryId = null on all matching subscriptions', async () => {
      const sub1 = repo.create({ name: 'Sub 1', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', categoryId: 'cat_10' });
      const sub2 = repo.create({ name: 'Sub 2', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1', categoryId: 'cat_20' });

      const clearedCount = repo.clearCategoryReferences('cat_10');
      assert.strictEqual(clearedCount, 1);

      assert.strictEqual(repo.findById(sub1.id)!.categoryId, null);
      assert.strictEqual(repo.findById(sub2.id)!.categoryId, 'cat_20');
    });
  });

  describe('ID Sequencing & Isolation', () => {
    it('IDs are monotonic per repository instance starting from sub_1', () => {
      const s1 = repo.create({ name: 'Sub A', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });
      const s2 = repo.create({ name: 'Sub B', amountPaise: 20000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });

      assert.strictEqual(s1.id, 'sub_1');
      assert.strictEqual(s2.id, 'sub_2');
    });

    it('fresh repository instance in beforeEach resets state and ID counter', () => {
      const freshRepo = new InMemorySubscriptionRepository();
      const s1 = freshRepo.create({ name: 'Fresh Sub', amountPaise: 10000, frequency: 'MONTHLY', startDate: '2026-10-01', accountId: 'acc_1' });

      assert.strictEqual(s1.id, 'sub_1');
      assert.strictEqual(freshRepo.findAll().length, 1);
    });
  });
});
