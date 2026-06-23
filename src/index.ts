// eslint-disable-next-line @typescript-eslint/no-require-imports
require('dotenv').config();
import {Logger} from 'tslog';
import * as commander from 'commander';
import {PocketsmithAPI} from './psapi';
import * as helper from './helper';
import * as transactions from './transactions';
import * as categories from './categories';
import * as feeds from './feeds';

export const log = new Logger({minLevel: parseInt(process.env.LOG_LEVEL || '3'), hideLogPositionForProduction: true});

async function main() {
  const program = new commander.Command('pocketsmith');
  program.configureHelp(helper.helpConfig);
  program.version('0.0.1');
  program.addOption(new commander.Option('-o, --output <format>', 'output format.').choices(['yaml', 'json', 'excel', 'table']).default('table'));
  program.option('--tr, --truncate-length <number>', `truncates strings to desired length, only applies to table output`, '100');
  program.option('-D, --debug', `enables debugging messages on standard output`);
  program.option('--api-key <key>', 'PocketSmith API key (overrides POCKETSMITH_API_KEY env var)');

  let psapiInstance: PocketsmithAPI | null = null;
  const getPsapi = (): PocketsmithAPI => {
    if (psapiInstance) return psapiInstance;
    const key = program.opts().apiKey ?? process.env.POCKETSMITH_API_KEY;
    if (!key) {
      throw new Error('API key required: set POCKETSMITH_API_KEY or use --api-key');
    }
    psapiInstance = new PocketsmithAPI(key);
    return psapiInstance;
  };

  program.addCommand(transactions.commands(getPsapi));
  program.addCommand(categories.commands(getPsapi));
  program.addCommand(feeds.commands(getPsapi));
  program.hook('preAction', thisCommand => {
    const output = program.opts().output ?? 'table';
    if (['json', 'yaml'].includes(output)) {
      log.settings.minLevel = 7; // suppress all log output for clean stdout
    } else if (thisCommand.opts().debug) {
      log.settings.minLevel = 2;
      log.debug('debug enabled');
      const opts = {...program.optsWithGlobals()};
      if (opts.apiKey) opts.apiKey = '[REDACTED]';
      log.debug(`cli global options:\n${JSON.stringify(opts, null, 4)}`);
    }
  });

  await program.parseAsync();
}

main().catch(err => log.error(err.message));
