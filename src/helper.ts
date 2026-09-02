import * as _ from 'lodash';
import * as commander from 'commander';
import YAML from 'yaml';
import {Workbook} from 'exceljs';
import {log} from './index';

export const helpConfig: commander.HelpConfiguration = {
  subcommandTerm: (cmd: commander.Command): string => {
    const args = cmd.registeredArguments
      .map(a => {
        const n = a.name() + (a.variadic ? '...' : '');
        return a.required ? `<${n}>` : `[${n}]`;
      })
      .join(' ');
    const name = cmd.name() + (cmd.alias() ? `|${cmd.alias()}` : '');
    return name + (args ? ` ${args}` : '') + (cmd.options.length ? ' [options]' : '');
  },

  commandUsage: (cmd: commander.Command): string => {
    let parentCmdNames = '';
    for (let parentCmd = cmd.parent; parentCmd; parentCmd = parentCmd.parent) {
      parentCmdNames = `${parentCmd.name()} ${parentCmdNames}`;
    }
    const alias = cmd.alias();
    const cmdName = alias ? `${cmd.name()}|${alias}` : cmd.name();
    let usage = cmd.usage();
    const hasOptions = /\[options\]/.test(usage);
    usage = usage.replace(/\[options\]\s*/g, '').trim();
    if (hasOptions) usage = usage ? `${usage} [options]` : '[options]';
    return `${parentCmdNames}${cmdName}${usage ? ` ${usage}` : ''}`;
  },

  formatHelp: (cmd: commander.Command, helper: commander.Help): string => {
    const termWidth = helper.padWidth(cmd, helper);

    function section(title: string, items: string[]): string[] {
      if (!items.length) return [];
      return ['', helper.styleTitle(title), items.map(i => `  ${i}`).join('\n')];
    }

    const out: string[] = [`${helper.styleTitle('Usage:')} ${helper.commandUsage(cmd)}`];

    const desc = helper.commandDescription(cmd);
    if (desc) out.push('', helper.styleCommandDescription(desc));

    out.push(
      ...section(
        'Arguments:',
        helper.visibleArguments(cmd).map(a => helper.formatItem(helper.argumentTerm(a), termWidth, helper.argumentDescription(a), helper))
      ),
      ...section(
        'Commands:',
        helper.visibleCommands(cmd).map(c => helper.formatItem(helper.subcommandTerm(c), termWidth, helper.subcommandDescription(c), helper))
      ),
      ...section(
        'Options:',
        helper.visibleOptions(cmd).map(o => helper.formatItem(helper.optionTerm(o), termWidth, helper.optionDescription(o), helper))
      )
    );

    return out.join('\n') + '\n';
  },
};

const TREE_NODE = '│  ';
const TREE_END_NODE = '└─ ';
const TREE_LEAF_NODE = '├─ ';
const TREE_EMPTY_SPACE = '   ';

export interface Node {
  id: string;
  title: string;
  children: Node[];
}

type Truncatable = string | object | TruncatableObject[];

interface TruncatableObject {
  [key: string]: Truncatable;
}

export interface FormatOutputOptions {
  truncateLength?: number;
  footer?: string;
  amountColumns?: string[];
}

export function formatOutput(data: object[], format = 'json', print = false, columns: null | string[] = null, truncateLength = 100, tableOptions?: FormatOutputOptions): string | object[] {
  let formattedData;
  const workbook = new Workbook();
  const transactions = workbook.addWorksheet('Transactions');

  if ((format === 'table' || format === 'excel') && !columns) {
    throw new Error('columns must be specified for table or excel format');
  }

  switch (format) {
    case 'json':
      formattedData = JSON.stringify(data, null, 4);
      break;
    case 'yaml':
      formattedData = YAML.stringify(data);
      break;
    case 'table':
      formattedData = truncateRecursively(getProperties(data, columns!), truncateLength);
      formattedData = Array.isArray(formattedData) ? formattedData : [formattedData];
      break;
    case 'excel':
      formattedData = getProperties(data, columns!);
      formattedData = Array.isArray(formattedData) ? formattedData : [formattedData];
      transactions.properties.defaultColWidth = 40;
      transactions.getRow(1).font = {bold: true};
      transactions.columns = Object.keys(formattedData[0]).map(o => ({
        header: _.startCase(o.toLowerCase().replaceAll('_', ' ').replaceAll('.', ' ')),
        key: o,
      }));
      transactions.autoFilter = 'A1:Z1';
      transactions.addRows(formattedData);
      workbook.xlsx
        .writeFile('./transactions.xlsx')
        .then(() => {
          log.info('written output to transactions.xlsx');
        })
        .catch(err => {
          log.error(`failed to write transactions.xlsx: ${err}`);
        });
      break;
    default:
      throw new Error('Unsupported format');
  }

  if (print) {
    if (format === 'table') {
      const rows = Array.isArray(formattedData) ? formattedData : [formattedData];
      formatTableOutput(rows as Record<string, unknown>[], columns!, {
        truncateLength,
        footer: tableOptions?.footer,
        amountColumns: tableOptions?.amountColumns,
      });
    } else if (format === 'excel') {
      console.table(formattedData);
    } else {
      console.log(formattedData);
    }
  }

  return formattedData;
}

export type CategoryExportRow = {
  category: string;
  netAmount: number;
  expenseAmount: number;
  incomeAmount: number;
  transactionCount: number;
};

export interface SummaryExport {
  categories: CategoryExportRow[];
  totalNetAmount: number;
  totalExpenseAmount: number;
  totalIncomeAmount: number;
  totalTransactionCount: number;
  firstTransactionDate?: string;
  lastTransactionDate?: string;
}

export function formatSummaryOutput(data: SummaryExport, format: string, print = true): string | void {
  switch (format) {
    case 'json':
      if (print) console.log(JSON.stringify(data, null, 4));
      return JSON.stringify(data, null, 4);
    case 'yaml':
      if (print) console.log(YAML.stringify(data));
      return YAML.stringify(data);
    case 'excel': {
      const workbook = new Workbook();
      const sheet = workbook.addWorksheet('Summary');
      const rowMapper = (c: CategoryExportRow) => ({
        Category: c.category,
        'Net Amount': c.netAmount,
        'Expense Amount': c.expenseAmount,
        'Income Amount': c.incomeAmount,
        'Transaction Count': c.transactionCount,
      });
      const totalRow = {
        Category: 'Total',
        'Net Amount': data.totalNetAmount,
        'Expense Amount': data.totalExpenseAmount,
        'Income Amount': data.totalIncomeAmount,
        'Transaction Count': data.totalTransactionCount,
      };
      const categoryRows = data.categories;
      const categoryDataRows = categoryRows.map(rowMapper);

      sheet.columns = [
        {header: 'Category', key: 'Category', width: 30},
        {header: 'Net Amount', key: 'Net Amount', width: 15},
        {header: 'Expense Amount', key: 'Expense Amount', width: 15},
        {header: 'Income Amount', key: 'Income Amount', width: 15},
        {header: 'Transaction Count', key: 'Transaction Count', width: 18},
      ];
      sheet.addRows([...categoryDataRows, [], totalRow]);

      const dateRow: (string | number)[] = [];
      if (data.firstTransactionDate || data.lastTransactionDate) {
        if (data.firstTransactionDate) {
          dateRow.push('First transaction', data.firstTransactionDate);
        }
        if (data.lastTransactionDate) {
          dateRow.push('Last transaction', data.lastTransactionDate);
        }
      }
      const hasDateHeader = dateRow.length > 0;
      if (hasDateHeader) {
        sheet.spliceRows(1, 0, dateRow, []);
        const dateRowObj = sheet.getRow(1);
        dateRowObj.getCell(1).font = {bold: true};
        if (dateRow.length >= 3) {
          dateRowObj.getCell(3).font = {bold: true};
        }
      }

      const headerRow = hasDateHeader ? 3 : 1;
      const totalRowNum = headerRow + categoryDataRows.length + 2;
      sheet.getRow(headerRow).font = {bold: true};
      sheet.getRow(totalRowNum).font = {bold: true};

      sheet.autoFilter = {
        from: {row: headerRow, column: 1},
        to: {row: totalRowNum, column: 5},
      };

      const currencyFmt = '$#,##0.00;[Red]-$#,##0.00';
      for (let r = headerRow + 1; r <= totalRowNum; r++) {
        const row = sheet.getRow(r);
        if (row.getCell(2).value !== undefined && typeof row.getCell(2).value === 'number') {
          row.getCell(2).numFmt = currencyFmt;
        }
        if (row.getCell(3).value !== undefined && typeof row.getCell(3).value === 'number') {
          row.getCell(3).numFmt = currencyFmt;
        }
        if (row.getCell(4).value !== undefined && typeof row.getCell(4).value === 'number') {
          row.getCell(4).numFmt = currencyFmt;
        }
      }

      workbook.xlsx
        .writeFile('./summary.xlsx')
        .then(() => log.info('written output to summary.xlsx'))
        .catch(err => log.error(`failed to write summary.xlsx: ${err}`));
      return;
    }
    default:
      throw new Error(`Unsupported format for summary export: ${format}`);
  }
}

function getTreeMaxWidth(nodes: Node[], prefix: string): number {
  let max = 0;
  for (let i = 0; i < nodes.length; i++) {
    const isLast = i === nodes.length - 1;
    const line = `${prefix}${isLast ? TREE_END_NODE : TREE_LEAF_NODE}${nodes[i].title}`;
    max = Math.max(max, line.length);
    if (nodes[i].children?.length) {
      const newPrefix = prefix + (isLast ? TREE_EMPTY_SPACE : TREE_NODE);
      max = Math.max(max, getTreeMaxWidth(nodes[i].children, newPrefix));
    }
  }
  return max;
}

// Draws parent/child tree for categories
export function drawTree(nodes: Node[], prefix: string = '') {
  for (let i = 0; i < nodes.length; i++) {
    const isLast = i === nodes.length - 1;
    console.log(`${prefix}${isLast ? TREE_END_NODE : TREE_LEAF_NODE}${nodes[i].title}`);

    const newPrefix = prefix + (isLast ? TREE_EMPTY_SPACE : TREE_NODE);
    if (nodes[i].children && nodes[i].children.length > 0) {
      drawTree(nodes[i].children, newPrefix);
    }
  }
}

export function drawTreeWithHeader(nodes: Node[]): void {
  const lineLen = Math.max(getTreeMaxWidth(nodes, ''), 8);
  const line = '─'.repeat(lineLen);
  console.log('Category');
  console.log(line);
  drawTree(nodes);
  console.log(line);
}

export interface CategoryStats {
  amount: number;
  expenseAmount: number;
  incomeAmount: number;
  transactionCount: number;
}

const ANSI_GREEN = '\x1b[32m';
const ANSI_RED = '\x1b[31m';
const ANSI_BLUE = '\x1b[34m';
const ANSI_RESET = '\x1b[0m';

export interface TableOutputOptions {
  truncateLength?: number;
  footer?: string;
  amountColumns?: string[];
}

function toHeaderLabel(key: string): string {
  return _.startCase(key.toLowerCase().replaceAll('_', ' ').replaceAll('.', ' '));
}

function formatCellValue(val: unknown, truncateLength: number): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return str.length > truncateLength ? _.truncate(str, {length: truncateLength}) : str;
}

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex -- ANSI escape codes
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

function padToVisible(str: string, width: number): string {
  const visible = stripAnsi(str).length;
  return str + ' '.repeat(Math.max(0, width - visible));
}

function formatAmountCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const n = Number(val);
  if (Number.isNaN(n)) return String(val);
  const color = n >= 0 ? ANSI_GREEN : ANSI_RED;
  return `${color}${n.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}${ANSI_RESET}`;
}

export function formatTableOutput(data: Record<string, unknown>[], columns: string[], options: TableOutputOptions = {}): void {
  const {truncateLength = 100, footer, amountColumns = []} = options;
  const amountSet = new Set(amountColumns.map(c => c.toLowerCase()));

  const headerLabels = columns.map(c => toHeaderLabel(c));
  const colWidths = columns.map((col, i) => {
    let max = headerLabels[i].length;
    for (const row of data) {
      const val = _.get(row, col);
      const str = amountSet.has(col.toLowerCase()) ? formatAmountCell(val) : formatCellValue(val, truncateLength);
      const len = stripAnsi(str).length;
      max = Math.max(max, Math.min(len, truncateLength));
    }
    return max;
  });

  const lineLen = colWidths.reduce((a, b) => a + b, 0) + (columns.length - 1) * 2;
  const line = '─'.repeat(lineLen);

  const headerRow = headerLabels.map((h, i) => h.padEnd(colWidths[i])).join('  ');
  console.log(headerRow);
  console.log(line);

  for (const row of data) {
    const cells = columns.map((col, i) => {
      const val = _.get(row, col);
      const str = amountSet.has(col.toLowerCase()) ? formatAmountCell(val) : formatCellValue(val, truncateLength);
      return padToVisible(str, colWidths[i]);
    });
    console.log(cells.join('  '));
  }

  console.log(line);
  if (footer) {
    console.log(footer);
    console.log(line);
  }
}

export function formatAmountAligned(amount: number, maxIntWidth: number): string {
  const n = _.round(amount, 2);
  const abs = Math.abs(n);
  const intPart = Math.floor(abs).toLocaleString();
  const decPart = (Math.round(abs * 100) % 100).toString().padStart(2, '0');
  const fullIntPart = (n < 0 ? '-' : '') + intPart;
  const paddedInt = fullIntPart.padStart(maxIntWidth);
  const color = n >= 0 ? ANSI_GREEN : ANSI_RED;
  return `${color}${paddedInt}.${decPart}${ANSI_RESET}`;
}

export function maxIntegerPartWidth(amounts: CategoryStats[]): number {
  if (amounts.length === 0) return 0;
  const widthFor = (n: number) => {
    const r = _.round(n, 2);
    const abs = Math.abs(r);
    const intPart = Math.floor(abs).toLocaleString();
    return ((r < 0 ? '-' : '') + intPart).length;
  };
  return Math.max(...amounts.flatMap(s => [widthFor(s.amount), widthFor(s.expenseAmount), widthFor(s.incomeAmount)]));
}

// Max width of left column (prefix + symbol + title) for alignment
export function collectMaxLeftWidth(nodes: Node[], prefix: string = ''): number {
  let max = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const isLast = i === nodes.length - 1;
    const symbol = isLast ? TREE_END_NODE : TREE_LEAF_NODE;
    const leftLen = (prefix + symbol + node.title).length;
    max = Math.max(max, leftLen);
    if (node.children?.length) {
      max = Math.max(max, collectMaxLeftWidth(node.children, prefix + (isLast ? TREE_EMPTY_SPACE : TREE_NODE)));
    }
  }
  return max;
}

const AMOUNT_COL_WIDTH = 3; // .XX
const AMOUNT_HEADER_MIN_WIDTH = Math.max('Net Amount'.length, 'Expense Amount'.length, 'Income Amount'.length);

function amountColWidth(maxIntWidth: number): number {
  return Math.max(maxIntWidth + AMOUNT_COL_WIDTH, AMOUNT_HEADER_MIN_WIDTH);
}

function padAmountToWidth(formatted: string, maxIntWidth: number, colW: number): string {
  const visibleWidth = maxIntWidth + AMOUNT_COL_WIDTH;
  const pad = Math.max(0, colW - visibleWidth);
  return ' '.repeat(pad) + formatted;
}

export interface TreeFooterData {
  totalNetAmount: number;
  totalExpenseAmount: number;
  totalIncomeAmount: number;
  totalTransactionCount: number;
  firstTransactionDate?: string;
  lastTransactionDate?: string;
}

export function printTreeFooter(data: TreeFooterData, leftWidth: number, maxIntWidth: number): void {
  const colW = amountColWidth(maxIntWidth);
  const netStr = padAmountToWidth(formatAmountAligned(data.totalNetAmount, maxIntWidth), maxIntWidth, colW);
  const expenseStr = padAmountToWidth(formatAmountAligned(data.totalExpenseAmount, maxIntWidth), maxIntWidth, colW);
  const incomeStr = padAmountToWidth(formatAmountAligned(data.totalIncomeAmount, maxIntWidth), maxIntWidth, colW);
  const countStr = `${ANSI_BLUE}[${data.totalTransactionCount}]${ANSI_RESET}`;
  const lineLen = leftWidth + 4 * (colW + 2) + 25;
  const line = '─'.repeat(lineLen);
  const leftPad = '   '; // align with tree content (after ├─ or └─)
  const totalLeft = `${leftPad}Total`.padEnd(leftWidth);
  console.log(`\n${line}`);
  console.log(`${totalLeft}  ${netStr}  ${expenseStr}  ${incomeStr}  ${countStr}`);
  console.log(line);
}

export interface TreeHeaderData {
  firstTransactionDate?: string;
  lastTransactionDate?: string;
}

// Prints header row for tree view (Category, Net Amount, Expense Amount, Income Amount, Transaction Count)
export function printTreeHeader(leftWidth: number, maxIntWidth: number, dates?: TreeHeaderData): void {
  const colW = amountColWidth(maxIntWidth);
  const categoryHeader = 'Category'.padEnd(leftWidth);
  const netHeader = 'Net Amount'.padStart(colW);
  const expenseHeader = 'Expense Amount'.padStart(colW);
  const incomeHeader = 'Income Amount'.padStart(colW);
  const countHeader = 'Transaction Count';
  const lineLen = leftWidth + 4 * (colW + 2) + 25;
  const line = '─'.repeat(lineLen);
  if (dates?.firstTransactionDate || dates?.lastTransactionDate) {
    const dateParts: string[] = [];
    if (dates.firstTransactionDate) dateParts.push(`First transaction: ${dates.firstTransactionDate}`);
    if (dates.lastTransactionDate) dateParts.push(`Last transaction: ${dates.lastTransactionDate}`);
    console.log(dateParts.join('  │  '));
  }
  console.log(line);
  console.log(`${categoryHeader}  ${netHeader}  ${expenseHeader}  ${incomeHeader}  ${countHeader}`);
  console.log(line);
}

// Draws category tree with amounts appended (same structure as drawTree, amounts rolled up from children)
export function drawTreeWithAmounts(nodes: Node[], categoryStats: Record<string, CategoryStats>, prefix: string = '', maxIntWidth?: number, maxLeftWidth?: number): void {
  const allAmounts = collectTreeAmounts(nodes, categoryStats);
  const intWidth = maxIntWidth ?? (allAmounts.length ? maxIntegerPartWidth(allAmounts) : 0);
  const colW = amountColWidth(intWidth);
  const leftWidth = maxLeftWidth ?? collectMaxLeftWidth(nodes, prefix);

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const isLast = i === nodes.length - 1;
    const direct = categoryStats[node.id] ?? {amount: 0, expenseAmount: 0, incomeAmount: 0, transactionCount: 0};

    let childAmount = 0;
    let childExpense = 0;
    let childIncome = 0;
    let childCount = 0;
    if (node.children && node.children.length > 0) {
      const childResults = collectTreeAmounts(node.children, categoryStats);
      childAmount = _.sumBy(childResults, 'amount');
      childExpense = _.sumBy(childResults, 'expenseAmount');
      childIncome = _.sumBy(childResults, 'incomeAmount');
      childCount = _.sumBy(childResults, 'transactionCount');
    }

    const rolledAmount = _.round(direct.amount + childAmount, 2);
    const rolledExpense = _.round(direct.expenseAmount + childExpense, 2);
    const rolledIncome = _.round(direct.incomeAmount + childIncome, 2);
    const rolledCount = direct.transactionCount + childCount;

    const symbol = isLast ? TREE_END_NODE : TREE_LEAF_NODE;
    const leftPart = `${prefix}${symbol}${node.title}`;
    const paddedLeft = leftPart.padEnd(leftWidth);
    const netStr = padAmountToWidth(formatAmountAligned(rolledAmount, intWidth), intWidth, colW);
    const expenseStr = padAmountToWidth(formatAmountAligned(rolledExpense, intWidth), intWidth, colW);
    const incomeStr = padAmountToWidth(formatAmountAligned(rolledIncome, intWidth), intWidth, colW);
    const countStr = `${ANSI_BLUE}[${rolledCount}]${ANSI_RESET}`;
    console.log(`${paddedLeft}  ${netStr}  ${expenseStr}  ${incomeStr}  ${countStr}`);

    if (node.children && node.children.length > 0) {
      drawTreeWithAmounts(node.children, categoryStats, prefix + (isLast ? TREE_EMPTY_SPACE : TREE_NODE), intWidth, leftWidth);
    }
  }
}

// Collects rolled-up amounts from tree (for computing totals)
export function collectTreeAmounts(nodes: Node[], categoryStats: Record<string, CategoryStats>): CategoryStats[] {
  const results: CategoryStats[] = [];
  const empty = {amount: 0, expenseAmount: 0, incomeAmount: 0, transactionCount: 0};
  for (const node of nodes) {
    const direct = categoryStats[node.id] ?? empty;
    let childAmount = 0;
    let childExpense = 0;
    let childIncome = 0;
    let childCount = 0;
    if (node.children?.length) {
      const childResults = collectTreeAmounts(node.children, categoryStats);
      childAmount = _.sumBy(childResults, 'amount');
      childExpense = _.sumBy(childResults, 'expenseAmount');
      childIncome = _.sumBy(childResults, 'incomeAmount');
      childCount = _.sumBy(childResults, 'transactionCount');
    }
    results.push({
      amount: _.round(direct.amount + childAmount, 2),
      expenseAmount: _.round(direct.expenseAmount + childExpense, 2),
      incomeAmount: _.round(direct.incomeAmount + childIncome, 2),
      transactionCount: direct.transactionCount + childCount,
    });
  }
  return results;
}

// Flattens tree to export rows (children under parents), using rolled amounts. When includeIndent is true, child categories are indented.
export function flattenTreeToExportRows(nodes: Node[], categoryStats: Record<string, CategoryStats>, indent = '', includeIndent = true): CategoryExportRow[] {
  const rows: CategoryExportRow[] = [];
  const amounts = collectTreeAmounts(nodes, categoryStats);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const stats = amounts[i];
    rows.push({
      category: includeIndent ? indent + node.title : node.title,
      netAmount: stats.amount,
      expenseAmount: stats.expenseAmount,
      incomeAmount: stats.incomeAmount,
      transactionCount: stats.transactionCount,
    });
    if (node.children?.length) {
      rows.push(...flattenTreeToExportRows(node.children, categoryStats, includeIndent ? indent + '  ' : '', includeIndent));
    }
  }
  return rows;
}

/** Resolves a category id from a flattened category list, given either an id or an exact (case-insensitive) title. Throws if the category can't be found unambiguously. */
export function resolveCategoryId(flat: Array<{id: string; title: string}>, opts: {id?: string; name?: string}): string {
  const {id: idOpt, name: nameOpt} = opts;

  if (nameOpt && idOpt) {
    throw new Error('use only one of --name or --id');
  }
  if (!nameOpt && !idOpt) {
    throw new Error('specify --name <title> or --id <categoryId>');
  }

  if (idOpt !== undefined) {
    const idStr = String(idOpt).trim();
    const found = flat.find(c => c.id === idStr);
    if (!found) {
      throw new Error(`no category with id ${idStr}; category must already exist`);
    }
    return found.id;
  }

  const needle = nameOpt!.trim().toLowerCase();
  const matches = flat.filter(c => c.title.toLowerCase() === needle);
  if (matches.length === 0) {
    throw new Error(`no category titled "${nameOpt}"; category must already exist`);
  }
  if (matches.length > 1) {
    const ids = matches.map(m => m.id).join(', ');
    throw new Error(`ambiguous category title "${nameOpt}" (${matches.length} matches, ids: ${ids}); use --id`);
  }
  return matches[0].id;
}

/** Flatten category tree from the API into id + title rows (for lookups). */
export function flattenCategoryRecords(categories: unknown[]): Array<{id: string; title: string}> {
  const result: Array<{id: string; title: string}> = [];
  const walk = (cats: unknown[]) => {
    for (const c of cats) {
      const cat = c as {id: number | string; title: string; children?: unknown[]};
      result.push({id: String(cat.id), title: cat.title});
      if (cat.children?.length) walk(cat.children);
    }
  };
  walk(categories);
  return result;
}

// Flattens categories to array preserving parent_id from API (ignores nested children structure)
function flattenCategoriesByParentId(cats: unknown[], result: Array<{id: string; title: string; parent_id: number | string | null}> = []): Array<{id: string; title: string; parent_id: number | string | null}> {
  for (const c of cats) {
    const cat = c as {id: number | string; title: string; parent_id?: number | string | null; children?: unknown[]};
    result.push({
      id: String(cat.id),
      title: cat.title,
      parent_id: cat.parent_id ?? null,
    });
    if (cat.children?.length) flattenCategoriesByParentId(cat.children, result);
  }
  return result;
}

// Builds tree from parent_id (API's children structure can be wrong - parent_id is authoritative)
export function buildCategoryTreeFromParentId(categories: unknown[]): Node[] {
  const flat = flattenCategoriesByParentId(categories);
  const byId = new Map<string, Node>();
  const roots: Node[] = [];

  for (const cat of flat) {
    byId.set(cat.id, {id: cat.id, title: cat.title, children: []});
  }

  for (const cat of flat) {
    const node = byId.get(cat.id)!;
    const parentId = cat.parent_id;
    if (parentId == null || parentId === '') {
      roots.push(node);
    } else {
      const parent = byId.get(String(parentId));
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
  }

  return roots;
}

// Returns category ids to exclude (excluded categories + their descendants)
export function getCategoryIdsToExclude(nodes: Node[], excludeTitles: string[]): Set<string> {
  const result = new Set<string>();
  const excludeLower = new Set(excludeTitles.map(t => t.toLowerCase()));
  const collectExcluded = (nodeList: Node[], parentExcluded: boolean): void => {
    for (const node of nodeList) {
      const isExcluded = parentExcluded || excludeLower.has(node.title.toLowerCase());
      if (isExcluded) result.add(node.id);
      if (node.children?.length) collectExcluded(node.children, isExcluded);
    }
  };
  collectExcluded(nodes, false);
  return result;
}

// Filters tree to exclude specified category titles (case-insensitive)
export function filterTree(nodes: Node[], excludeTitles: string[]): Node[] {
  if (excludeTitles.length === 0) return nodes;
  const excludeLower = excludeTitles.map(t => t.toLowerCase());
  return nodes
    .filter(node => !excludeLower.includes(node.title.toLowerCase()))
    .map(node => ({
      ...node,
      children: node.children?.length ? filterTree(node.children, excludeTitles) : [],
    }));
}

export function getCategoryInfo(nodes: Node[]): {[key: string]: string} {
  const categories: {[key: string]: string} = {};

  for (let i = 0; i < nodes.length; i++) {
    categories[nodes[i].title] = nodes[i].id;

    // Recursively process the children
    if (nodes[i].children && nodes[i].children.length > 0) {
      // Merge the result of the recursive call with the current categories
      Object.assign(categories, getCategoryInfo(nodes[i].children));
    }
  }

  return categories;
}

// Recursively truncates string values within objects and arrays to the specified maxLength.
export function truncateRecursively<T = Truncatable>(input: Truncatable, maxLength = 50): T {
  if (typeof input === 'string') {
    return _.truncate(input, {length: maxLength}) as T;
  } else if (Array.isArray(input)) {
    return input.map(item => truncateRecursively<TruncatableObject>(item, maxLength)) as unknown as T;
  } else if (typeof input === 'object' && input !== null) {
    const result: TruncatableObject = {};
    Object.keys(input).forEach(key => {
      result[key] = truncateRecursively<Truncatable>(input[key as keyof typeof input], maxLength);
    });
    return result as unknown as T;
  }
  return input as T; // Return unchanged if not a string, object, or array
}

export function extractProperties<T extends object>(obj: T, properties: string[]): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  properties.forEach(property => {
    const value = _.get(obj, property);

    if (value !== undefined) {
      // Regex to match full date-time (ISO 8601 with time part)
      const isoDateTimeRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?$/;

      if (typeof value === 'string' && isoDateTimeRegex.test(value)) {
        output[property] = new Date(value).toLocaleString();
      } else {
        output[property] = value;
      }
    }
  });

  return output;
}

export function getProperties<T extends object>(objOrArray: T | T[], properties: string[]): Record<string, unknown> | Record<string, unknown>[] {
  if (Array.isArray(objOrArray)) {
    return objOrArray.map(obj => extractProperties(obj, properties));
  }
  return extractProperties(objOrArray, properties);
}
