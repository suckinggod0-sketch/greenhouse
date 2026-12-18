import { app } from 'electron';
import { launchDesktopWithRecovery } from './lifecycle';
import { realDependencies } from './real-dependencies';

function startDesktop(): void {
  const dependencies = realDependencies();

  void launchDesktopWithRecovery(dependencies).catch(error => {
    dependencies.logError(error, 'fatal Electron startup');
    dependencies.showStartupFatal(error instanceof Error ? error : new Error(String(error)));
    app.quit();
  });
}

startDesktop();
