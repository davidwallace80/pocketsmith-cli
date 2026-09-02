import * as _ from 'lodash';
import * as commander from 'commander';
import {log} from './index';
import {CategoryApply, PocketsmithAPI} from './psapi';
import * as helper from './helper';
import {createCategoryRule} from './categories';

export function commands(getPsapi: () => PocketsmithAPI) {
  const cmd = new commander.Command('transactions').alias('t').description('transaction related commands');
  cmd.configureHelp(helper.helpConfig);
  cmd
    .command('list [search]')
    .alias('l')
    .description('list transactions')
    .option('-a, --all', 'return all transactions')
    .option('-p, --page <number>', 'return all transactions on specified page')
    .option('-s, --start-date <yyyy-mm-dd>', 'return transactions after start date')
    .option('-e, --end-date <yyyy-mm-dd>', 'return transactions before end date')
    .option('-u, --updated-since <yyyy-mm-dd>', 'return transactions after updated date')
    .addOption(new commander.Option('-t, --type <debit|credit>', 'return transactions of specified type').choices(['debit', 'credit']))
    .option('--un, --uncategorised', 'return uncatagorised transactions only')
    .option('--pe, --pending', 'include pending transactions')
    .option('--nr, --needs-review', 'return transactions needing review only')
    .option('--cat, --category <category>', 'return transactions matching category')
    .option('--la, --label <label>', 'return transactions matching label')
    .addOption(new commander.Option('--this <day|week|month|year>', 'return transactions for this period').choices(['day', 'week', 'month', 'year']))
    .addOption(new commander.Option('--last <day|week|month|year>', 'return transactions for last period').choices(['day', 'week', 'month', 'year']))
    .option('--sum', 'sum returned transactions')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);

      if (this.opts().this) {
        const startDate = new Date();
        if (this.opts().this === 'week') {
          startDate.setDate(startDate.getDate() - startDate.getDay());
        } else if (this.opts().this === 'month') {
          startDate.setDate(1);
        } else if (this.opts().this === 'year') {
          startDate.setDate(1);
          startDate.setMonth(0);
        }

        this.opts().startDate = startDate.toISOString().split('T')[0];
      }

      if (this.opts().last) {
        const startDate = new Date();
        const endDate = new Date();

        if (this.opts().last === 'day') {
          // Move to the previous day
          startDate.setDate(startDate.getDate() - 1);
          endDate.setTime(startDate.getTime()); // Ensure endDate matches startDate
        } else if (this.opts().last === 'week') {
          // Move to the Sunday of the previous week
          startDate.setDate(startDate.getDate() - startDate.getDay() - 7);

          // Set end date to the following Saturday (6 days after the start of the week)
          endDate.setTime(startDate.getTime()); // Copy startDate first
          endDate.setDate(startDate.getDate() + 6); // Now move to Saturday
        } else if (this.opts().last === 'month') {
          // Move to the first day of the previous month
          startDate.setDate(1);
          startDate.setMonth(startDate.getMonth() - 1);

          // Move to the last day of the previous month
          endDate.setTime(startDate.getTime()); // Copy startDate first
          endDate.setMonth(startDate.getMonth() + 1); // Move to the next month
          endDate.setDate(0); // Set to last day of the previous month
        } else if (this.opts().last === 'year') {
          // Move to January 1st of the previous year
          startDate.setFullYear(startDate.getFullYear() - 1);
          startDate.setMonth(0);
          startDate.setDate(1);

          // Move to December 31st of that year
          endDate.setFullYear(startDate.getFullYear());
          endDate.setMonth(11);
          endDate.setDate(31);
        }

        // Convert to YYYY-MM-DD format
        this.opts().startDate = startDate.toISOString().split('T')[0];
        this.opts().endDate = endDate.toISOString().split('T')[0];
      }

      const psapi = getPsapi();
      const response = await psapi.listTransactions({search: this.args[0], ...this.opts()});

      if (!this.opts().pending) {
        response.data = response.data.filter(f => f.status === 'posted');
      }

      if (this.opts().category) {
        log.warn('category parameter filters on returned results, use --all to filter on all transactions');
        response.data = response.data.filter(f => f.category?.title.toLowerCase() === this.opts().category.toLowerCase());
      }

      if (this.opts().label) {
        log.warn('label parameter filters on returned results, use --all to filter on all transactions');
        response.data = response.data.filter(f => f.labels?.some((o: string) => o.toLowerCase().includes(this.opts().label.toLowerCase())));
      }

      const columns = ['id', 'status', 'date', 'original_payee', 'amount', 'category.title', 'labels', 'transaction_account.name'];
      const opts = this.optsWithGlobals();
      const tableOptions: helper.FormatOutputOptions | undefined =
        opts.output === 'table'
          ? {
              amountColumns: ['amount'],
              footer: this.opts().sum ? `Total: ${_.sumBy(response.data, 'amount').toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}` : undefined,
            }
          : undefined;
      helper.formatOutput(response.data, opts.output, true, columns, opts.truncateLength, tableOptions);

      if (response.metadata?.pagesTotal !== undefined && response.metadata.pagesTotal > 1) {
        log.warn(`only page ${response.metadata.page} of ${response.metadata.pagesTotal} retieved, use --page <number> to get more or --all to get all.`);
      }

      if (opts.output === 'table') {
        log.warn(`some values may be truncated in table view, use --truncate-length to increase. current value=${opts.truncateLength}`);
      }
    });

  cmd
    .command('summary [search]')
    .alias('s')
    .alias('st')
    .description('summarise transactions by category in tree view with spend overlay')
    .option('-s, --start-date <yyyy-mm-dd>', 'return transactions after start date')
    .option('-e, --end-date <yyyy-mm-dd>', 'return transactions before end date')
    .option('-u, --updated-since <yyyy-mm-dd>', 'return transactions after updated date')
    .addOption(new commander.Option('-t, --type <debit|credit>', 'return transactions of specified type').choices(['debit', 'credit']))
    .option('--un, --uncategorised', 'return uncatagorised transactions only')
    .option('--pe, --pending', 'include pending transactions')
    .option('--nr, --needs-review', 'return transactions needing review only')
    .option('--cat, --category <category>', 'return transactions matching category')
    .option('--la, --label <label>', 'return transactions matching label')
    .addOption(new commander.Option('--this <day|week|month|year>', 'return transactions for this period').choices(['day', 'week', 'month', 'year']))
    .addOption(new commander.Option('--last <day|week|month|year>', 'return transactions for last period').choices(['day', 'week', 'month', 'year']))
    .option('--exclude-category <categories>', 'exclude categories from summary (comma-separated)')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);

      if (this.opts().this) {
        const startDate = new Date();
        if (this.opts().this === 'week') {
          startDate.setDate(startDate.getDate() - startDate.getDay());
        } else if (this.opts().this === 'month') {
          startDate.setDate(1);
        } else if (this.opts().this === 'year') {
          startDate.setDate(1);
          startDate.setMonth(0);
        }
        this.opts().startDate = startDate.toISOString().split('T')[0];
      }

      if (this.opts().last) {
        const startDate = new Date();
        const endDate = new Date();
        if (this.opts().last === 'day') {
          startDate.setDate(startDate.getDate() - 1);
          endDate.setTime(startDate.getTime());
        } else if (this.opts().last === 'week') {
          startDate.setDate(startDate.getDate() - startDate.getDay() - 7);
          endDate.setTime(startDate.getTime());
          endDate.setDate(startDate.getDate() + 6);
        } else if (this.opts().last === 'month') {
          startDate.setDate(1);
          startDate.setMonth(startDate.getMonth() - 1);
          endDate.setTime(startDate.getTime());
          endDate.setMonth(startDate.getMonth() + 1);
          endDate.setDate(0);
        } else if (this.opts().last === 'year') {
          startDate.setFullYear(startDate.getFullYear() - 1);
          startDate.setMonth(0);
          startDate.setDate(1);
          endDate.setFullYear(startDate.getFullYear());
          endDate.setMonth(11);
          endDate.setDate(31);
        }
        this.opts().startDate = startDate.toISOString().split('T')[0];
        this.opts().endDate = endDate.toISOString().split('T')[0];
      }

      if (!this.opts().startDate && !this.opts().endDate && !this.opts().this && !this.opts().last) {
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        this.opts().startDate = startOfMonth.toISOString().split('T')[0];
        const endOfMonth = new Date();
        this.opts().endDate = endOfMonth.toISOString().split('T')[0];
      }

      const psapi = getPsapi();
      const [transactionsResponse, categoriesResponse] = await Promise.all([psapi.listTransactions({search: this.args[0], all: true, ...this.opts()}), psapi.getCategories()]);

      let data = transactionsResponse.data;
      if (!this.opts().pending) {
        data = data.filter((f: {status: string}) => f.status === 'posted');
      }
      if (this.opts().category) {
        log.warn('category parameter filters on returned results, use --all to filter on all transactions');
        data = data.filter((f: {category?: {title: string}}) => f.category?.title?.toLowerCase() === this.opts().category.toLowerCase());
      }
      if (this.opts().label) {
        log.warn('label parameter filters on returned results, use --all to filter on all transactions');
        data = data.filter((f: {labels?: string[]}) => f.labels?.some((o: string) => o.toLowerCase().includes(this.opts().label.toLowerCase())));
      }

      const byCategoryId = _.groupBy(data, (t: {category?: {id: number | string; title: string}; amount: number}) => (t.category ? String(t.category.id) : t.amount >= 0 ? 'uncategorised-income' : 'uncategorised-expenses'));
      const excludeCategoryOpt = this.opts().excludeCategory;
      const excludeCategoryNames = excludeCategoryOpt
        ? String(excludeCategoryOpt)
            .split(',')
            .map((c: string) => c.trim().toLowerCase())
            .filter(Boolean)
        : [];
      const categoryTree = helper.buildCategoryTreeFromParentId(categoriesResponse.data);
      const categoryIdsToExclude = helper.getCategoryIdsToExclude(categoryTree, excludeCategoryNames);
      if (excludeCategoryNames.includes('uncategorised') || excludeCategoryNames.includes('uncategorised income')) {
        categoryIdsToExclude.add('uncategorised-income');
      }
      if (excludeCategoryNames.includes('uncategorised') || excludeCategoryNames.includes('uncategorised expenses')) {
        categoryIdsToExclude.add('uncategorised-expenses');
      }

      const filteredEntries = Object.entries(byCategoryId).filter(([categoryId]) => !categoryIdsToExclude.has(categoryId));

      const categoryStats: Record<string, helper.CategoryStats> = {};
      for (const [categoryId, transactions] of filteredEntries) {
        const amounts = transactions as {amount: number}[];
        const expenseAmount = _.round(
          _.sumBy(amounts, t => (t.amount < 0 ? t.amount : 0)),
          2
        );
        const incomeAmount = _.round(
          _.sumBy(amounts, t => (t.amount > 0 ? t.amount : 0)),
          2
        );
        categoryStats[categoryId] = {
          amount: _.round(_.sumBy(transactions, 'amount'), 2),
          expenseAmount,
          incomeAmount,
          transactionCount: transactions.length,
        };
      }

      let filteredTree = helper.filterTree(categoryTree, excludeCategoryNames);
      const uncategorisedNodes: helper.Node[] = [];
      if (categoryStats['uncategorised-income'] && !categoryIdsToExclude.has('uncategorised-income')) {
        uncategorisedNodes.push({id: 'uncategorised-income', title: 'Uncategorised Income', children: []});
      }
      if (categoryStats['uncategorised-expenses'] && !categoryIdsToExclude.has('uncategorised-expenses')) {
        uncategorisedNodes.push({id: 'uncategorised-expenses', title: 'Uncategorised Expenses', children: []});
      }
      if (uncategorisedNodes.length > 0) {
        filteredTree = [...filteredTree, ...uncategorisedNodes];
      }
      const treeAmounts = helper.collectTreeAmounts(filteredTree, categoryStats);

      const netAmount = _.round(_.sum(filteredEntries.flatMap(([, transactions]) => _.sumBy(transactions, 'amount'))), 2);
      const totalTransactionCount = _.sum(filteredEntries.map(([, transactions]) => transactions.length));
      const totalExpenseAmount = _.round(_.sum(filteredEntries.flatMap(([, transactions]) => _.sumBy(transactions, (t: {amount: number}) => (t.amount < 0 ? t.amount : 0)))), 2);
      const totalIncomeAmount = _.round(_.sum(filteredEntries.flatMap(([, transactions]) => _.sumBy(transactions, (t: {amount: number}) => (t.amount > 0 ? t.amount : 0)))), 2);

      const allFilteredTransactions = filteredEntries.flatMap(([, transactions]) => transactions);
      const dates = allFilteredTransactions
        .map((t: {date?: string}) => t.date)
        .filter((d): d is string => Boolean(d))
        .map(d => (d.includes('T') ? d.split('T')[0] : d));
      const firstTransactionDate = dates.length ? (_.min(dates) ?? undefined) : undefined;
      const lastTransactionDate = dates.length ? (_.max(dates) ?? undefined) : undefined;

      const outputFormat = this.optsWithGlobals().output ?? 'table';

      if (['json', 'yaml', 'excel'].includes(outputFormat)) {
        const includeIndent = outputFormat === 'excel';
        const categoriesTree = helper.flattenTreeToExportRows(filteredTree, categoryStats, '', includeIndent);
        const exportData: helper.SummaryExport = {
          categories: categoriesTree,
          totalNetAmount: netAmount,
          totalExpenseAmount,
          totalIncomeAmount,
          totalTransactionCount,
          firstTransactionDate,
          lastTransactionDate,
        };

        helper.formatSummaryOutput(exportData, outputFormat);
      } else {
        const allAmounts = treeAmounts;
        const maxIntWidth = allAmounts.length ? helper.maxIntegerPartWidth(allAmounts) : 0;
        const maxLeftWidth = helper.collectMaxLeftWidth(filteredTree, '');

        helper.printTreeHeader(maxLeftWidth, maxIntWidth, {
          firstTransactionDate,
          lastTransactionDate,
        });
        helper.drawTreeWithAmounts(filteredTree, categoryStats, '', maxIntWidth, maxLeftWidth);
        helper.printTreeFooter(
          {
            totalNetAmount: netAmount,
            totalExpenseAmount,
            totalIncomeAmount,
            totalTransactionCount,
          },
          maxLeftWidth,
          maxIntWidth
        );
      }
    });

  cmd
    .command('categorise <transactionId>')
    .alias('c')
    .description('assign an existing category to a transaction')
    .option('--name <title>', 'category title (exact match, case-insensitive)')
    .option('--id <categoryId>', 'category id')
    .option('--add-rule', 'also create a category rule so future transactions with a matching payee are categorised automatically')
    .option('--rule-match <pattern>', "payee pattern for the new rule (defaults to the transaction's payee); requires --add-rule")
    .addOption(new commander.Option('--apply <uncategorised|all|none>', 'which existing transactions the new rule should apply to').choices(['uncategorised', 'all', 'none']).default('none'))
    .action(async function (transactionId: string) {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);

      const nameOpt = this.opts().name as string | undefined;
      const idOpt = this.opts().id as string | undefined;
      const addRule = this.opts().addRule as boolean | undefined;
      const ruleMatchOpt = this.opts().ruleMatch as string | undefined;
      const applyOpt = this.opts().apply as CategoryApply;

      if (ruleMatchOpt && !addRule) {
        throw new Error('--rule-match requires --add-rule');
      }

      const tid = Number.parseInt(String(transactionId), 10);
      if (!Number.isFinite(tid)) {
        throw new Error(`invalid transaction id: ${transactionId}`);
      }

      const psapi = getPsapi();
      const categoriesResponse = await psapi.getCategories();
      const flat = helper.flattenCategoryRecords(categoriesResponse.data);
      const categoryId = Number.parseInt(helper.resolveCategoryId(flat, {id: idOpt, name: nameOpt}), 10);

      const response = await psapi.updateTransaction(tid, {category_id: categoryId});
      const columns = ['id', 'status', 'date', 'original_payee', 'amount', 'category.title', 'category.id', 'labels', 'transaction_account.name'];
      const opts = this.optsWithGlobals();
      helper.formatOutput([response.data], opts.output, true, columns, opts.truncateLength);

      if (addRule) {
        const ruleMatch = ruleMatchOpt ?? (response.data.payee as string);
        log.info(`creating category rule: "${ruleMatch}" -> category ${categoryId}`);
        const ruleResponse = await createCategoryRule(psapi, {id: String(categoryId)}, ruleMatch, applyOpt);
        const ruleColumns = ['id', 'category.title', 'payee_matches', 'created_at', 'updated_at'];
        helper.formatOutput([ruleResponse.data], opts.output, true, ruleColumns, opts.truncateLength);
      }
    });

  cmd
    .command('label <transactionId> [labels...]')
    .alias('la')
    .description('append labels to a transaction; use --replace, --remove, or --clear to change behaviour')
    .option('--replace', 'replace all existing labels with the provided ones')
    .option('--remove', 'remove the provided labels from existing ones')
    .option('--clear', 'remove all labels')
    .action(async function (transactionId: string, labels: string[]) {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);

      const tid = Number.parseInt(String(transactionId), 10);
      if (!Number.isFinite(tid)) {
        throw new Error(`invalid transaction id: ${transactionId}`);
      }

      const {replace, remove, clear} = this.opts();

      if ([replace, remove, clear].filter(Boolean).length > 1) {
        throw new Error('use only one of --replace, --remove, or --clear');
      }
      if ((remove || clear) && labels.length === 0 && !clear) {
        throw new Error('--remove requires at least one label');
      }

      const psapi = getPsapi();
      let newLabels: string[];

      if (replace) {
        newLabels = labels;
      } else if (clear) {
        newLabels = [];
      } else {
        const current = await psapi.getTransaction(tid);
        const existing: string[] = current.data.labels ?? [];
        if (remove) {
          newLabels = existing.filter(l => !labels.includes(l));
        } else {
          const toAdd = labels.filter(l => !existing.includes(l));
          newLabels = [...existing, ...toAdd];
        }
      }

      const response = await psapi.updateTransaction(tid, {labels: newLabels});
      const columns = ['id', 'status', 'date', 'original_payee', 'amount', 'category.title', 'labels', 'transaction_account.name'];
      const opts = this.optsWithGlobals();
      helper.formatOutput([response.data], opts.output, true, columns, opts.truncateLength);
    });

  return cmd;
}
