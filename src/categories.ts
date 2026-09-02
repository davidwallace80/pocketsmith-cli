import * as _ from 'lodash';
import * as commander from 'commander';
import {log} from './index';
import {CategoryApply, PocketsmithAPI} from './psapi';
import {checkbox, confirm, editor, expand, search} from '@inquirer/prompts';
import * as helper from './helper';

/** Resolves the target category and creates a category rule matching the given payee pattern. Shared between `categories rules create` and `transactions categorise --add-rule`. */
export async function createCategoryRule(psapi: PocketsmithAPI, category: {id?: string; name?: string}, pattern: string, apply: CategoryApply) {
  const categoriesResponse = await psapi.getCategories();
  const flat = helper.flattenCategoryRecords(categoriesResponse.data);
  const categoryId = helper.resolveCategoryId(flat, category);
  return psapi.newCategoryRule(categoryId, pattern, apply);
}

export function commands(getPsapi: () => PocketsmithAPI) {
  const cmd = new commander.Command('categories').alias('c').description('category related commands');
  cmd.configureHelp(helper.helpConfig);
  cmd
    .command('list')
    .alias('l')
    .description('list categories')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      const psapi = getPsapi();
      const response = await psapi.getCategories();
      const columns = ['id', 'title', 'children', 'parrent_id', 'roll_up'];
      helper.formatOutput(response.data, this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  cmd
    .command('tree')
    .alias('t')
    .description('list categories as tree')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      const psapi = getPsapi();
      const response = await psapi.getCategories();
      const tree = helper.buildCategoryTreeFromParentId(response.data);
      helper.drawTreeWithHeader(tree);
    });

  const rules = new commander.Command('rules').alias('r').description('category rules related commands');
  rules.configureHelp(helper.helpConfig);

  rules
    .command('list')
    .alias('l')
    .description('list category rules')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      const psapi = getPsapi();
      const response = await psapi.getCategoryRules();
      const columns = ['id', 'category.title', 'payee_matches'];
      helper.formatOutput(response.data, this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  rules
    .command('create <pattern>')
    .alias('c')
    .description('create a category rule matching a payee pattern')
    .option('--name <title>', 'category title (exact match, case-insensitive)')
    .option('--id <categoryId>', 'category id')
    .addOption(new commander.Option('--apply <uncategorised|all|none>', 'which existing transactions this rule should apply to').choices(['uncategorised', 'all', 'none']).default('none'))
    .action(async function (pattern: string) {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      const psapi = getPsapi();
      const response = await createCategoryRule(psapi, {id: this.opts().id, name: this.opts().name}, pattern, this.opts().apply);
      const columns = ['id', 'category.title', 'payee_matches', 'created_at', 'updated_at'];
      helper.formatOutput([response.data], this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  rules
    .command('wizard')
    .alias('w')
    .description('generate category rules from uncategorised transaction patterns')
    .action(async function () {
      log.info('fetching all uncatagorised transactions');
      const psapi = getPsapi();
      const response = await psapi.listTransactions({uncategorised: true, all: true});

      const counts = _.countBy(
        response.data.map((o: {original_payee: string}) => {
          return o.original_payee;
        }),
        (str: string) => str.toUpperCase().split(' - ')[0].split(' ').slice(0, 3).join(' ')
      );
      const filteredCounts = _.pickBy(counts, (count: number) => count >= 5);
      const sortedCounts = _.fromPairs(_.sortBy(_.toPairs(filteredCounts), ([, count]) => -count));

      let merchantKeywords = await checkbox({
        message: 'Select merchant keywords belonging to the same category:',
        loop: false,
        pageSize: 25,
        required: true,
        choices: Object.keys(sortedCounts).map(k => {
          return {name: `${k} (${sortedCounts[k]} transactions)`, value: k, short: `\n${k}`};
        }),
      });

      const edit = await confirm({message: 'Edit merchant keywords?:', default: false});
      if (edit) {
        merchantKeywords = (
          await editor({
            message: '',
            default: merchantKeywords.join('\n'),
            waitForUseInput: false,
          })
        ).split('\n');
      }

      const categoryId = await search({
        message: 'Select category:',
        source: async input => {
          const getCategoriesFetched = async () => {
            return await getPsapi().getCategories();
          };
          const getCategories = _.memoize(getCategoriesFetched);
          const categories = await getCategories();
          const catInfo = helper.getCategoryInfo(categories.data);
          const response = Object.keys(catInfo).map(o => ({name: o, value: catInfo[o]}));

          return input ? response.filter(f => f.name.toLowerCase().includes((input as string).toLowerCase())) : response;
        },
      });

      const option: CategoryApply = await expand({
        message: 'Apply rule to existing transactions?:',
        expanded: true,
        default: 'u',
        choices: [
          {
            key: 'u',
            value: 'uncategorised',
          },
          {
            key: 'a',
            value: 'all',
          },
          {
            key: 'n',
            value: 'none',
          },
        ],
      });

      log.info('creating category rule');
      const ruleResponse = (
        await Promise.all(
          merchantKeywords.map(async keyword => {
            return await getPsapi().newCategoryRule(categoryId, keyword, option);
          })
        )
      ).map(o => o.data);

      const columns = ['id', 'category.title', 'payee_matches', 'created_at', 'updated_at'];
      helper.formatOutput(ruleResponse, this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  cmd.addCommand(rules);

  return cmd;
}
