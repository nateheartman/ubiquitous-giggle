<script lang="ts">
  /**
   * Settings → Automations: the Slack incoming webhook automations post to
   * (kept on this computer, sent only to Slack), and what to expect from
   * scheduled rules in a desktop app.
   */
  import { automate } from '../automate.svelte';
  import { api } from '../api';
  import { validWebUrl, okStatus } from '../db/automation';
  import { ui } from '../ui.svelte';
  import { t } from '../i18n';

  let slack = $state(automate.settings.slackUrl);
  let testing = $state(false);

  function save() {
    automate.saveSettings({ slackUrl: slack.trim() });
  }

  async function test() {
    save();
    testing = true;
    try {
      const r = await api.automationPost(slack.trim(), JSON.stringify({ text: t('settings.automations.slack.testMessage') }));
      if (okStatus(r.status)) ui.toast(t('settings.automations.slack.testOk'));
      else ui.error(t('settings.automations.slack.testFailed', { status: r.status }));
    } catch (e) {
      ui.error(e);
    } finally {
      testing = false;
    }
  }
</script>

<div class="group">
  <div class="group-row col">
    <div class="row-label">
      {t('settings.automations.slack.label')}
      <small>{t('settings.automations.slack.hint')}</small>
    </div>
    <div class="line">
      <input class="text" type="url" bind:value={slack} placeholder="https://hooks.slack.com/services/…" aria-label={t('settings.automations.slack.label')} onchange={save} />
      <button class="btn small raised" disabled={!validWebUrl(slack) || testing} onclick={() => void test()}>{t('settings.automations.slack.test')}</button>
    </div>
  </div>
  <div class="group-row col">
    <div class="row-label">
      {t('settings.automations.schedule.label')}
      <small>{t('settings.automations.schedule.hint')}</small>
    </div>
  </div>
  <div class="group-row col">
    <div class="row-label">
      {t('settings.automations.privacy.label')}
      <small>{t('settings.automations.privacy.hint')}</small>
    </div>
  </div>
</div>

<style>
  .col {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .line {
    display: flex;
    gap: 6px;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
</style>
