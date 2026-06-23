import * as commander from 'commander';
import {log} from './index';
import {PocketsmithAPI} from './psapi';
import * as helper from './helper';

export function commands(getPsapi: () => PocketsmithAPI) {
  const cmd = new commander.Command('feeds').alias('f').description('feeds related commands');
  cmd.configureHelp(helper.helpConfig);
  cmd
    .command('list')
    .alias('l')
    .description('list bank feeds')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      const psapi = getPsapi();
      const response = await psapi.getFeeds();

      const columns = ['id', 'provider.name', 'status', 'status_changed_at'];
      helper.formatOutput(response.data, this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  cmd
    .command('sync <id...>')
    .alias('s')
    .description('sync bank feeds')
    .action(async function () {
      log.debug(`cli command options:\n${JSON.stringify(this.opts(), null, 4)}`);
      log.debug(this.args[0]);

      const psapi = getPsapi();
      const response = await psapi.syncFeeds(...this.args);
      const columns = ['id', 'provider.name', 'status', 'status_changed_at'];
      helper.formatOutput(response.data, this.optsWithGlobals().output, true, columns, this.optsWithGlobals().truncateLength);
    });

  return cmd;
}
