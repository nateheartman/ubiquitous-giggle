<script lang="ts">
  /**
   * The app's mark: ThoughtCraft's Thinking Man, the same art as the app icon.
   * (Upstream draws its own hands mark from logo-art.ts; a fork needs its own.)
   */
  import art from '../../assets/logo.png';

  let { size = 20, class: klass = '' }: { size?: number; class?: string } = $props();
</script>

<img class="logo {klass}" src={art} width={size} height={size} alt="" aria-hidden="true" draggable="false" />

<style>
  .logo {
    display: block;
    flex: none;
  }
</style>
